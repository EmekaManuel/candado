/**
 * Devnet end-to-end: a Squads v4 multisig vault is the `owner` (Ed25519 factor) of a Candado vault.
 *
 *   1. Create a 2-of-3 Squads multisig; fund its vault PDA (it pays Candado rent as owner).
 *   2. create_vault and activate_vault (Falcon INIT proof) executed by the Squads vault through
 *      vault_transaction_execute. Both messages are too large for one transaction, so they go
 *      through Squads transaction buffers.
 *   3. Deploy beacon v1 with a single key, move its upgrade authority to the Candado vault signer,
 *      register it through Squads.
 *   4. Refusals: execute with 1 of 2 approvals (Squads refuses); a fully approved upgrade carrying a
 *      bad Falcon signature (Candado refuses: BadFalconSignature).
 *   5. Upgrade beacon v1 -> v2: 2-of-3 Squads approvals AND a Falcon-512 signature verified onchain.
 *   6. Falcon-only recovery start, cancelled by the Squads owner.
 *
 * Devnet only: every send goes through the SDK's sendTx, which refuses any non-devnet genesis.
 * usage: node scripts/squads/squads-owner-e2e.ts   (KEYPAIR=~/.config/solana/candado-devnet.json)
 */
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ComputeBudgetProgram, Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram,
  TransactionInstruction, TransactionMessage,
} from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import {
  AuthorityKind, CandadoTxError, FalconKeypair, NoFalconSigner, activateVaultSpec, assertDevnet,
  cancelRecoveryIx, createVaultIx, explorerAddress, explorerTx, falconInstruction, fetchVault,
  initRecoverySpec, keypairWallet, programDataAddress, readUpgradeBufferHash, registerAuthorityIx,
  sendTx, setUpgradeAuthorityIx, sha256, upgradeProgramSpec, vaultAddress, vaultSignerAddress,
  type FalconSigner, type FalconActionSpec, type SentTx,
} from "@candado/sdk";

const URL = "https://api.devnet.solana.com"; // devnet only
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const KEYPAIR = process.env.KEYPAIR ?? join(homedir(), ".config/solana/candado-devnet.json");
const SQUADS = multisig.PROGRAM_ID;
// Squads approvals take several transactions; give the Falcon approval room (~10 min of slots).
const EXPIRY_SLOTS = 1500n;
const EXEC_CU = 600_000;

const connection = new Connection(URL, "confirmed");
const funderKp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(KEYPAIR, "utf8"))));
const funder = keypairWallet(funderKp);
const tmp = mkdtempSync(join(tmpdir(), "candado-squads-"));
const log: { step: string; tx: string; cu?: number; size: number }[] = [];

const ok = (s: string) => console.log(`\x1b[32m✓\x1b[0m ${s}`);
const step = (s: string) => console.log(`\n\x1b[1m== ${s}\x1b[0m`);
async function send(label: string, ixs: TransactionInstruction[], signers: Keypair[] = [], skipPreflight = false): Promise<SentTx> {
  const r = await sendTx(connection, funder, ixs, signers, { skipPreflight });
  log.push({ step: label, tx: r.signature, cu: r.computeUnits, size: r.size });
  console.log(`  ${label}: ${r.size} B${r.computeUnits ? `, ${r.computeUnits.toLocaleString()} CU` : ""}  ${explorerTx(r.signature)}`);
  return r;
}
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const isBudget = (ix: TransactionInstruction) => ix.programId.equals(ComputeBudgetProgram.programId);

// ------------------------------------------------------------------ Squads helpers

const members = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
const createKey = Keypair.generate();
const [msPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
const [squadsVault] = multisig.getVaultPda({ multisigPda: msPda, index: 0 });

async function nextIndex(): Promise<bigint> {
  const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, msPda);
  return BigInt(ms.transactionIndex.toString()) + 1n;
}

function transactionBufferPda(creator: PublicKey, bufferIndex: number) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("multisig"), msPda.toBuffer(), Buffer.from("transaction_buffer"), creator.toBuffer(), Buffer.from([bufferIndex])],
    SQUADS)[0];
}

/** Store a vault transaction (through a transaction buffer when the message is large) and open a proposal. */
async function propose(label: string, inner: TransactionInstruction[]): Promise<bigint> {
  const index = await nextIndex();
  const message = new TransactionMessage({ payerKey: squadsVault, recentBlockhash: PublicKey.default.toBase58(), instructions: inner.filter((i) => !isBudget(i)) });
  const bytes = multisig.utils.transactionMessageToMultisigTransactionMessageBytes({ message, vaultPda: squadsVault });
  const creator = members[0];
  const [transactionPda] = multisig.getTransactionPda({ multisigPda: msPda, index });
  if (bytes.length <= 700) {
    await send(`${label}: vault transaction`, [multisig.instructions.vaultTransactionCreate({
      multisigPda: msPda, transactionIndex: index, creator: creator.publicKey, rentPayer: funderKp.publicKey,
      vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message,
    })], [creator]);
  } else {
    const bufferIndex = 0;
    const buffer = transactionBufferPda(creator.publicKey, bufferIndex);
    const CHUNK = 800;
    await send(`${label}: Squads buffer create (${bytes.length} B message)`, [multisig.generated.createTransactionBufferCreateInstruction(
      { multisig: msPda, transactionBuffer: buffer, creator: creator.publicKey, rentPayer: funderKp.publicKey, systemProgram: SystemProgram.programId },
      { args: { bufferIndex, vaultIndex: 0, finalBufferHash: Array.from(sha256(bytes)), finalBufferSize: bytes.length, buffer: bytes.subarray(0, CHUNK) } },
      SQUADS)], [creator]);
    for (let off = CHUNK; off < bytes.length; off += CHUNK) {
      await send(`${label}: Squads buffer extend`, [multisig.generated.createTransactionBufferExtendInstruction(
        { multisig: msPda, transactionBuffer: buffer, creator: creator.publicKey },
        { args: { buffer: bytes.subarray(off, off + CHUNK) } }, SQUADS)], [creator]);
    }
    await send(`${label}: vault transaction from buffer`, [multisig.generated.createVaultTransactionCreateFromBufferInstruction({
      vaultTransactionCreateItemMultisig: msPda, vaultTransactionCreateItemTransaction: transactionPda,
      vaultTransactionCreateItemCreator: creator.publicKey, vaultTransactionCreateItemRentPayer: funderKp.publicKey,
      vaultTransactionCreateItemSystemProgram: SystemProgram.programId, transactionBuffer: buffer, creator: creator.publicKey,
    }, { args: { vaultIndex: 0, ephemeralSigners: 0, transactionMessage: new Uint8Array(6), memo: null } }, SQUADS)], [creator]);
  }
  await send(`${label}: proposal`, [multisig.instructions.proposalCreate({ multisigPda: msPda, transactionIndex: index, creator: creator.publicKey, rentPayer: funderKp.publicKey })], [creator]);
  return index;
}

async function approve(label: string, index: bigint, member: Keypair) {
  await send(`${label}: approve (${member.publicKey.toBase58().slice(0, 4)}…)`, [multisig.instructions.proposalApprove({ multisigPda: msPda, transactionIndex: index, member: member.publicKey })], [member]);
}

/** skipPreflight lands expected refusals onchain, so they have an explorer link. */
async function execute(label: string, index: bigint, skipPreflight = false): Promise<SentTx> {
  const { instruction } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda: msPda, transactionIndex: index, member: members[0].publicKey });
  return send(`${label}: execute`, [ComputeBudgetProgram.setComputeUnitLimit({ units: EXEC_CU }), instruction], [members[0]], skipPreflight);
}

/** Fully approved (2 of 3) and executed. */
async function viaSquads(label: string, inner: TransactionInstruction[]): Promise<SentTx> {
  const index = await propose(label, inner);
  await approve(label, index, members[0]);
  await approve(label, index, members[1]);
  return execute(label, index);
}

async function expectFail(label: string, fn: () => Promise<unknown>, match: RegExp): Promise<string | undefined> {
  try { await fn(); } catch (e) {
    const text = e instanceof CandadoTxError ? `${e.errorName ?? ""} ${e.message} ${e.logs.join("\n")}` : String(e);
    if (!match.test(text)) throw new Error(`${label}: failed for the wrong reason:\n${text}`);
    const sig = e instanceof CandadoTxError ? e.receipt?.signature : undefined;
    if (sig) log.push({ step: `${label} (refused)`, tx: sig, size: e instanceof CandadoTxError ? e.receipt?.size ?? 0 : 0, cu: e instanceof CandadoTxError ? e.receipt?.computeUnits : undefined });
    ok(`${label}: refused (${match.source})${sig ? `  ${explorerTx(sig)}` : " (preflight)"}`);
    return sig;
  }
  throw new Error(`${label}: expected a refusal, but it succeeded`);
}

const falconIx = async (spec: FalconActionSpec, signer: FalconSigner, nonce: bigint) => {
  const slot = BigInt(await connection.getSlot("confirmed"));
  return falconInstruction(spec, { signer, nonce, expirySlot: slot + EXPIRY_SLOTS });
};

// ------------------------------------------------------------------ run

async function main() {
  await assertDevnet(connection);
  const start = await connection.getBalance(funderKp.publicKey);
  console.log(`funder ${funderKp.publicKey.toBase58()}  ${(start / LAMPORTS_PER_SOL).toFixed(3)} SOL`);

  step("Squads v4: 2-of-3 multisig");
  const [programConfigPda] = multisig.getProgramConfigPda({});
  const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfigPda);
  const { Permissions } = multisig.types;
  await send("multisig create", [multisig.instructions.multisigCreateV2({
    treasury: programConfig.treasury, creator: funderKp.publicKey, multisigPda: msPda, configAuthority: null,
    threshold: 2, members: members.map((m) => ({ key: m.publicKey, permissions: Permissions.all() })),
    timeLock: 0, createKey: createKey.publicKey, rentCollector: null,
  })], [createKey]);
  await send("fund Squads vault", [SystemProgram.transfer({ fromPubkey: funderKp.publicKey, toPubkey: squadsVault, lamports: 0.05 * LAMPORTS_PER_SOL })]);
  ok(`multisig ${msPda.toBase58()}  vault PDA ${squadsVault.toBase58()}`);

  step("Candado vault owned by the Squads vault PDA");
  const falcon = await FalconKeypair.generate();
  const vault = vaultAddress(squadsVault, 1n);
  const vs = vaultSignerAddress(vault);
  await viaSquads("create_vault", createVaultIx({ owner: squadsVault, vault, vaultId: 1n, falconPublicKey: falcon.publicKey, recoveryDelaySecs: 60, label: "squads-e2e", demo: true }));
  const act = await viaSquads("activate_vault", await falconIx(activateVaultSpec({ owner: squadsVault, vault }), falcon, 0n));
  let v = await fetchVault(connection, vault);
  if (!v || v.status !== "Active" || !v.owner.equals(squadsVault) || v.nonce !== 1n) throw new Error(`vault not active as expected: ${JSON.stringify(v)}`);
  ok(`vault ${vault.toBase58()} Active, owner = Squads vault PDA, nonce 1 (execute ${act.computeUnits?.toLocaleString()} CU)`);

  step("beacon v1 with a single key -> Candado vault signer");
  const beaconKey = join(tmp, "beacon.json");
  sh("solana-keygen", ["new", "--no-bip39-passphrase", "-s", "-o", beaconKey]);
  const beacon = new PublicKey(sh("solana", ["address", "-k", beaconKey]));
  sh("solana", ["program", "deploy", join(ROOT, "demo/beacon/out/beacon_v1.so"), "--program-id", beaconKey, "-k", KEYPAIR, "--url", URL, "--max-sign-attempts", "30"]);
  await send("SetAuthority beacon -> vault signer", [setUpgradeAuthorityIx(beacon, funderKp.publicKey, vs)]);
  await viaSquads("register_authority", registerAuthorityIx({ owner: squadsVault, vault, asset: beacon, kind: AuthorityKind.ProgramUpgrade }));
  ok(`beacon ${beacon.toBase58()} upgrade authority = vault signer ${vs.toBase58()}`);

  step("beacon v2 buffer, handed to the vault signer");
  const buffer = new PublicKey(sh("bash", [join(ROOT, "scripts/beacon-write-buffer.sh"), vs.toBase58()]));
  const bufferHash = await readUpgradeBufferHash(connection, buffer);
  const upSpec = upgradeProgramSpec({ owner: squadsVault, vault, program: beacon, buffer, bufferHash });

  step("refusal 1: 1 of 2 approvals (Squads)");
  const good = await falconIx(upSpec, falcon, 1n);
  const idx = await propose("upgrade", good);
  await approve("upgrade", idx, members[0]);
  await expectFail("execute below threshold", () => execute("upgrade (1/2)", idx, true), /InvalidProposalStatus|0x177d|6013/);

  step("refusal 2: 2 of 2 approvals, bad Falcon signature (Candado)");
  const badIdx = await propose("upgrade with bad Falcon", await falconIx(upSpec, new NoFalconSigner(), 1n));
  await approve("upgrade with bad Falcon", badIdx, members[0]);
  await approve("upgrade with bad Falcon", badIdx, members[1]);
  await expectFail("Squads-approved upgrade without Falcon", () => execute("upgrade with bad Falcon", badIdx, true), /BadFalconSignature/);
  v = await fetchVault(connection, vault);
  if (v?.nonce !== 1n) throw new Error("nonce moved after a refused action");

  step("upgrade beacon v1 -> v2: Squads 2-of-3 + Falcon-512");
  await approve("upgrade", idx, members[1]);
  const up = await execute("upgrade", idx);
  const pd = await connection.getAccountInfo(programDataAddress(beacon));
  const v2 = readFileSync(join(ROOT, "demo/beacon/out/beacon_v2.so"));
  if (!pd || !Buffer.from(pd.data.subarray(45, 45 + v2.length)).equals(v2)) throw new Error("ProgramData does not hold beacon v2");
  v = await fetchVault(connection, vault);
  if (v?.nonce !== 2n) throw new Error(`nonce ${v?.nonce} after upgrade, expected 2`);
  ok(`beacon is v2 (ProgramData bytes match); nonce 2; execute ${up.computeUnits?.toLocaleString()} CU, ${up.size} B`);

  step("recovery: Falcon-only start, Squads owner cancels");
  const newOwner = Keypair.generate().publicKey;
  await send("init_recovery (Falcon only, funder pays)", await falconIx(initRecoverySpec({ payer: funderKp.publicKey, vault, newOwner }), falcon, 2n));
  v = await fetchVault(connection, vault);
  if (!v?.pendingRecovery?.newOwner.equals(newOwner)) throw new Error("recovery not pending");
  await viaSquads("cancel_recovery", cancelRecoveryIx({ owner: squadsVault, vault }));
  v = await fetchVault(connection, vault);
  if (v?.pendingRecovery || !v?.owner.equals(squadsVault) || v.nonce !== 4n) throw new Error(`cancel did not apply: ${JSON.stringify(v, (_, x) => typeof x === "bigint" ? x.toString() : x)}`);
  ok("recovery cancelled by the multisig; owner unchanged; nonce 4");

  const end = await connection.getBalance(funderKp.publicKey);
  const summary = {
    when: new Date().toISOString(), squadsProgram: SQUADS.toBase58(), multisig: msPda.toBase58(), squadsVault: squadsVault.toBase58(),
    members: members.map((m) => m.publicKey.toBase58()), threshold: 2, candadoVault: vault.toBase58(), vaultSigner: vs.toBase58(),
    beacon: beacon.toBase58(), costSol: (start - end) / LAMPORTS_PER_SOL, txs: log,
  };
  const out = process.env.SUMMARY_OUT ?? join(tmp, "squads-e2e.json");
  writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log(`\n\x1b[32mALL PASSED\x1b[0m  multisig ${explorerAddress(msPda)}\n  vault ${explorerAddress(vault)}\n  cost ${summary.costSol.toFixed(4)} SOL  summary ${out}`);
}

main().catch((e) => {
  console.error(`\n\x1b[31mFAILED\x1b[0m ${e instanceof CandadoTxError ? `${e.message}\n${e.logs.slice(-15).join("\n")}` : e?.stack ?? e}`);
  process.exit(1);
});
