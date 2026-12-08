/**
 * Devnet: run every Candado action once with a plain wallet owner and record its compute units, so the SDK's
 * COMPUTE_UNITS limits can be set from measurements. Covers the actions the main integration script skips:
 * transfer_token, set_mint_authority (mint and freeze), set_program_authority, rotate_falcon_key (stage,
 * approve, activate) and rotate_owner.
 *
 * A fresh owner is funded from KEYPAIR and swept back at the end; the beacon is closed to reclaim its rent.
 * Devnet only: the SDK's sendTx refuses any non-devnet genesis, and the CLIs are called with -u devnet.
 * usage: node scripts/squads/all-actions-devnet.ts   (needs solana + spl-token CLIs, demo/beacon/out)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  AuthorityKind, FalconKeypair, TOKEN_PROGRAM_ID, assertDevnet, cancelRecovery, createAndActivateVault, explorerTx, fetchVault,
  keypairWallet, lockMint, lockProgram, mintTo, rotateFalconKey, rotateOwner, setMintAuthority, setProgramAuthority,
  startRecovery, transferSol, transferToken, type SentTx,
} from "@candado/sdk";

const URL = "https://api.devnet.solana.com"; // devnet only
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const KEYPAIR = process.env.KEYPAIR ?? join(homedir(), ".config/solana/candado-devnet.json");
const connection = new Connection(URL, "confirmed");
const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(KEYPAIR, "utf8"))));
const owner = Keypair.generate();
const tmp = mkdtempSync(join(tmpdir(), "candado-actions-"));
const ownerFile = join(tmp, "owner.json");
writeFileSync(ownerFile, JSON.stringify(Array.from(owner.secretKey)));
const ctx = { connection, wallet: keypairWallet(owner) };
const results: { action: string; cu?: number; size: number; tx: string }[] = [];

const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const spl = (...args: string[]) => sh("spl-token", [...args, "--url", URL, "--fee-payer", ownerFile, "--output", "json"]);
const pause = () => new Promise((resolve) => setTimeout(resolve, 1500)); // stay under the public RPC's rate limit
function record(action: string, r: SentTx) {
  results.push({ action, cu: r.computeUnits, size: r.size, tx: r.signature });
  console.log(`  ${action.padEnd(26)} ${String(r.computeUnits?.toLocaleString() ?? "?").padStart(8)} CU  ${r.size} B  ${explorerTx(r.signature)}`);
}
async function sweep() {
  const bal = await connection.getBalance(owner.publicKey);
  if (bal > 10_000) {
    await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: funder.publicKey, lamports: bal - 5000 })), [owner]);
    console.log(`swept ${(bal - 5000) / LAMPORTS_PER_SOL} SOL back`);
  }
}

async function main() {
  await assertDevnet(connection);
  await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: owner.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL })), [funder]);
  console.log(`owner ${owner.publicKey.toBase58()}`);

  const falcon = await FalconKeypair.generate();
  const { vault, vaultSigner, create, activate } = await createAndActivateVault(ctx, { falcon, demo: true, label: "all-actions" });
  record("create_vault", create); record("activate_vault", activate);

  // Token: mint + freeze authority locked, a token account owned by the vault signer (the treasury).
  const mint = new PublicKey(JSON.parse(spl("create-token", "--decimals", "0", "--mint-authority", ownerFile, "--enable-freeze")).commandOutput.address);
  const treasuryAccount = Keypair.generate(); const taFile = join(tmp, "ta.json");
  writeFileSync(taFile, JSON.stringify(Array.from(treasuryAccount.secretKey)));
  spl("create-account", mint.toBase58(), taFile, "--owner", vaultSigner.toBase58());
  spl("create-account", mint.toBase58(), "--owner", owner.publicKey.toBase58());
  const ownerAccount = PublicKey.findProgramAddressSync([owner.publicKey.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"))[0];
  record("register (mint authority)", await lockMint(ctx, { vault, mint, kind: AuthorityKind.MintAuthority }));
  record("register (freeze)", await lockMint(ctx, { vault, mint, kind: AuthorityKind.FreezeAuthority }));
  record("mint_to", await mintTo(ctx, { vault, mint, to: treasuryAccount.publicKey, amount: 1000n, falcon }));
  record("transfer_token", await transferToken(ctx, { vault, mint, from: treasuryAccount.publicKey, to: ownerAccount, amount: 400n, falcon }));
  record("set_mint_authority (freeze)", await setMintAuthority(ctx, { vault, mint, kind: AuthorityKind.FreezeAuthority, newAuthority: owner.publicKey, falcon }));
  record("set_mint_authority (mint)", await setMintAuthority(ctx, { vault, mint, kind: AuthorityKind.MintAuthority, newAuthority: owner.publicKey, falcon }));

  await pause();
  // Program: deploy beacon with the owner key, lock it, hand it back out, close it to reclaim rent.
  const beaconFile = join(tmp, "beacon.json");
  sh("solana-keygen", ["new", "--no-bip39-passphrase", "-s", "-o", beaconFile]);
  const beacon = new PublicKey(sh("solana", ["address", "-k", beaconFile]));
  sh("solana", ["program", "deploy", join(ROOT, "demo/beacon/out/beacon_v1.so"), "--program-id", beaconFile, "-k", ownerFile, "--url", URL, "--max-sign-attempts", "30"]);
  record("lock + register program", await lockProgram(ctx, { vault, program: beacon }));
  record("set_program_authority", await setProgramAuthority(ctx, { vault, program: beacon, newAuthority: owner.publicKey, falcon }));
  sh("solana", ["program", "close", beacon.toBase58(), "--bypass-warning", "-k", ownerFile, "--url", URL]);

  await pause();
  // Treasury SOL.
  await sendAndConfirmTransaction(connection, new Transaction().add(SystemProgram.transfer({ fromPubkey: owner.publicKey, toPubkey: vaultSigner, lamports: 5_000_000 })), [owner]);
  record("transfer_sol", await transferSol(ctx, { vault, to: owner.publicKey, lamports: 2_000_000n, falcon }));

  await pause();
  // Recovery start + cancel.
  record("init_recovery", await startRecovery(ctx, { vault, newOwner: Keypair.generate().publicKey, falcon }));
  record("cancel_recovery", await cancelRecovery(ctx, { vault }));

  await pause(); await pause();
  // Falcon key rotation (stage, old key approves, new key proves possession), then owner rotation.
  const newFalcon = await FalconKeypair.generate();
  const rot = await rotateFalconKey(ctx, { vault, oldFalcon: falcon, newFalcon });
  record("stage_falcon_key", rot.stage); record("rotate_falcon_key", rot.approve); record("activate_rotated_key", rot.activate);
  const newOwner = Keypair.generate().publicKey;
  record("rotate_owner (new Falcon key)", await rotateOwner(ctx, { vault, newOwner, falcon: newFalcon }));
  const v = await fetchVault(connection, vault);
  if (!v?.owner.equals(newOwner)) throw new Error("owner rotation did not apply");

  const out = process.env.SUMMARY_OUT ?? join(tmp, "all-actions.json");
  writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), vault: vault.toBase58(), mint: mint.toBase58(), beacon: beacon.toBase58(), results }, null, 2));
  console.log(`\nALL ACTIONS PASSED  vault ${vault.toBase58()}  summary ${out}`);
}

// A 429 from the public RPC can surface as an unhandled rejection; always return the owner's SOL first.
let fatal = false;
const bail = async (e: unknown) => { if (fatal) return; fatal = true; console.error("FAILED", (e as Error)?.message ?? e); await sweep().catch(() => console.error(`sweep failed; owner key is in ${ownerFile}`)); process.exit(1); };
process.on("unhandledRejection", bail);
process.on("uncaughtException", bail);
main().then(sweep, async (e) => { console.error("FAILED", e?.message ?? e, e?.logs?.slice?.(-8)?.join("\n") ?? ""); await sweep(); process.exit(1); });
