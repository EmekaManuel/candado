import { Buffer } from "buffer";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createInitializeMint2Instruction,
  getAssociatedTokenAddressSync, MINT_SIZE,
} from "@solana/spl-token";
import {
  Connection, Keypair, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY,
  SystemProgram, Transaction, TransactionInstruction, type AccountInfo,
} from "@solana/web3.js";
import {
  Action, AuthorityKind, BPF_LOADER_UPGRADEABLE, DEVNET_RPC, PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID,
  accountDiscriminator, assertDevnet, concat, createBufferIxs, decodeMint, decodeProgramData, enc,
  isMintAccount, mintToSpec, programDataAddress, runFalconAction, sendTx, setBufferAuthorityIx, sha256, toHex,
  u32le, u64le, upgradeProgramSpec, vaultSignerAddress, writeBufferIx, type Ctx, type FalconAuthorization, type FalconSigner, type SentTx,
} from "@candado/sdk";
import { connectionSource, scan, type Cluster, type ScanReport } from "@candado/sdk/scan";
import beaconV1 from "./assets/beacon-v1.bin?url";
import beaconV2 from "./assets/beacon-v2.bin?url";

export const PUBLIC_BEACON = "B9kBRym3zWV9uSyUjiYA8jtJMkRD3TqJR4LdqWTEvimD";
export const devnet = new Connection(import.meta.env.VITE_DEVNET_RPC_URL?.trim() || DEVNET_RPC, {
  commitment: "confirmed",
});

export async function scanAddress(address: string, cluster: Cluster, knownVault?: string) {
  if (cluster === "devnet") {
    await assertDevnet(devnet);
    return scan(connectionSource(devnet, "devnet"), address, { knownVaults: knownVault ? [knownVault] : [] });
  }
  const base = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "";
  const result = await fetch(base + "/api/scan?" + new URLSearchParams({ address }), { signal: AbortSignal.timeout(35_000) });
  const payload = await result.json().catch(() => null) as (ScanReport & { error?: string }) | null;
  if (!result.ok) throw new Error(payload?.error ?? "Mainnet scanning is temporarily unavailable.");
  if (!payload || payload.cluster !== "mainnet" || !Array.isArray(payload.items)) throw new Error("The server did not return a mainnet scan.");
  return payload;
}

export const authorityNames = {
  [AuthorityKind.ProgramUpgrade]: "Upgrade authority",
  [AuthorityKind.MintAuthority]: "Mint authority",
  [AuthorityKind.FreezeAuthority]: "Freeze authority",
} as const;

export interface AuthorityRecord {
  asset: PublicKey;
  kind: AuthorityKind;
  registeredAt: number;
  held: boolean;
}

const authorityDiscriminator = accountDiscriminator("AuthorityRecord");

function mintProgram(account: AccountInfo<Buffer> | null) {
  if (account && isMintAccount(account.owner.toBase58(), account.data, TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58())) {
    return account.owner;
  }
}

function holder(account: AccountInfo<Buffer> | null, kind: AuthorityKind) {
  if (kind === AuthorityKind.ProgramUpgrade) {
    return account?.owner.equals(BPF_LOADER_UPGRADEABLE) ? decodeProgramData(account.data).authority : null;
  }
  if (!account || !mintProgram(account)) return null;
  const mint = decodeMint(account.data, account.owner.equals(TOKEN_2022_PROGRAM_ID));
  return kind === AuthorityKind.MintAuthority ? mint.mintAuthority : mint.freezeAuthority;
}

export async function readAuthority(ctx: Ctx, asset: PublicKey, kind: AuthorityKind) {
  const address = kind === AuthorityKind.ProgramUpgrade ? programDataAddress(asset) : asset;
  const account = await ctx.connection.getAccountInfo(address);
  return { authority: holder(account, kind), tokenProgram: mintProgram(account) };
}

export async function readRegistry(address: PublicKey): Promise<AuthorityRecord[]> {
  const registered = await devnet.getProgramAccounts(PROGRAM_ID, { filters: [
    { dataSize: 82 },
    { memcmp: { offset: 0, bytes: Buffer.from(concat(authorityDiscriminator, address.toBytes())).toString("base64"), encoding: "base64" } },
  ] });
  const records = registered.map(({ account }) => {
    const data = account.data;
    return {
      asset: new PublicKey(data.subarray(40, 72)), kind: data[72] as AuthorityKind,
      registeredAt: Number(data.readBigInt64LE(73)),
    };
  }).filter(record => record.kind in authorityNames);
  const signer = vaultSignerAddress(address).toBase58();
  const verified: AuthorityRecord[] = [];
  for (let offset = 0; offset < records.length; offset += 100) {
    const page = records.slice(offset, offset + 100);
    const accounts = await devnet.getMultipleAccountsInfo(page.map(record =>
      record.kind === AuthorityKind.ProgramUpgrade ? programDataAddress(record.asset) : record.asset));
    verified.push(...page.map((record, index) => ({ ...record, held: holder(accounts[index], record.kind) === signer })));
  }
  return verified.sort((left, right) => right.registeredAt - left.registeredAt);
}

const eventTitles = {
  VaultCreated: "Vault created", VaultActivated: "Vault activated", AuthorityRegistered: "Authority registered",
  RecoveryStarted: "Recovery started", RecoveryCancelled: "Recovery cancelled", RecoveryCompleted: "Recovery completed",
  OwnerRotated: "Owner rotated", FalconKeyStaged: "Falcon key staged", FalconKeyRotated: "Falcon key rotated", ActionExecuted: "Action executed",
};
const eventNames = new Map(Object.entries(eventTitles).map(([event, title]) => [
  toHex(sha256(enc.encode("event:" + event)).subarray(0, 8)), title,
]));
const actionTitles: Partial<Record<Action, string>> = {
  [Action.Upgrade]: "Program upgraded", [Action.SetProgramAuthority]: "Upgrade authority changed",
  [Action.MintTo]: "Tokens minted", [Action.SetMintAuthority]: "Mint or freeze authority changed",
  [Action.TransferSol]: "SOL transferred", [Action.TransferToken]: "Tokens transferred",
};

function eventTitle(lines: string[], vault: PublicKey) {
  const stack: string[] = [];
  for (const line of lines) {
    const invocation = /^Program (\w+) invoke \[\d+\]$/.exec(line);
    if (invocation) stack.push(invocation[1]);
    if (/^Program \w+ (success|failed:)/.test(line)) stack.pop();
    if (!line.startsWith("Program data: ") || stack.at(-1) !== PROGRAM_ID.toBase58()) continue;
    const data = Buffer.from(line.slice(14), "base64");
    if (data.length < 40 || !data.subarray(8, 40).equals(vault.toBuffer())) continue;
    const event = eventNames.get(toHex(data.subarray(0, 8)));
    if (event) return event === eventTitles.ActionExecuted ? actionTitles[data[40] as Action] ?? event : event;
  }
}

export interface VaultEvent {
  signature: string;
  title: string;
  at: number | null;
  failed: boolean;
  computeUnits?: number;
}

export async function readEvents(vault: PublicKey, before?: string, limit = 8): Promise<VaultEvent[]> {
  const recent = await devnet.getSignaturesForAddress(vault, { limit, before });
  if (recent.length === 0) return [];
  const transactions = await devnet.getTransactions(recent.map(entry => entry.signature), {
    commitment: "confirmed", maxSupportedTransactionVersion: 0,
  }).catch(() => []);
  return recent.map(({ signature, blockTime, err }, index) => {
    const meta = transactions[index]?.meta;
    return {
      signature, at: blockTime ?? null, failed: !!err, computeUnits: meta?.computeUnitsConsumed,
      title: err ? "Transaction rejected" : eventTitle(meta?.logMessages ?? [], vault) ?? "Vault transaction",
    };
  });
}

export async function clockTime(connection: Connection) {
  const clock = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY);
  if (!clock || clock.data.length < 40) throw new Error("Devnet did not return the recovery clock.");
  return Number(clock.data.readBigInt64LE(32));
}

export type BrowserCtx = Ctx & { signAll?: (txs: Transaction[]) => Promise<Transaction[]> };
export interface BufferDraft {
  account: Keypair;
  owner: PublicKey;
  written: number;
}
export function newBufferDraft(owner: PublicKey): BufferDraft {
  return { account: Keypair.generate(), owner, written: 0 };
}

const beaconAssets = { v1: beaconV1, v2: beaconV2 };
async function beaconBytes(version: keyof typeof beaconAssets) {
  const result = await fetch(beaconAssets[version]);
  if (!result.ok) throw new Error("The beacon demo file could not be loaded.");
  return new Uint8Array(await result.arrayBuffer());
}

type Progress = (label: string) => void;
async function writeBeaconBuffer(ctx: BrowserCtx, draft: BufferDraft, elf: Uint8Array, progress: Progress) {
  const { connection, wallet } = ctx;
  if (!wallet.publicKey.equals(draft.owner)) throw new Error("Connect the wallet that started this buffer.");
  const buffer = draft.account.publicKey;
  const account = await connection.getAccountInfo(buffer);
  if (!account) {
    draft.written = 0;
    progress("Creating the beacon buffer");
    await sendTx(connection, wallet, await createBufferIxs(connection, wallet.publicKey, buffer, wallet.publicKey, elf.length), [draft.account]);
  }
  const chunkSize = 900;
  const count = Math.ceil(elf.length / chunkSize);
  const write = (index: number) => {
    const offset = index * chunkSize;
    return writeBufferIx(buffer, wallet.publicKey, offset, elf.subarray(offset, offset + chunkSize));
  };
  if (ctx.signAll) {
    while (draft.written < count) {
      const first = draft.written;
      const last = Math.min(first + 6, count);
      progress("Approve beacon writes " + (first + 1) + "–" + last + " of " + count);
      const block = await connection.getLatestBlockhash("confirmed");
      const batch = Array.from({ length: last - first }, (_, i) =>
        new Transaction({ feePayer: wallet.publicKey, ...block }).add(write(first + i)));
      const signed = await ctx.signAll(batch);
      for (const tx of signed) {
        const signature = await connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 });
        const confirmation = await connection.confirmTransaction({ ...block, signature }, "confirmed");
        if (confirmation.value.err) throw new Error("A beacon write was rejected. Retry to resume writing the buffer.");
        draft.written++;
        progress("Writing beacon code · " + draft.written + " of " + count);
      }
    }
  } else {
    while (draft.written < count) {
      progress("Approve beacon write " + (draft.written + 1) + " of " + count);
      await sendTx(connection, wallet, [write(draft.written)]);
      draft.written++;
    }
  }
  return buffer;
}

export async function deployBeacon(ctx: BrowserCtx, program: Keypair, draft: BufferDraft, progress: Progress) {
  await assertDevnet(ctx.connection);
  const address = program.publicKey;
  if ((await ctx.connection.getAccountInfo(address))?.executable) return address;
  const elf = await beaconBytes("v1");
  const buffer = await writeBeaconBuffer(ctx, draft, elf, progress);
  const payer = ctx.wallet.publicKey;
  const programSpace = 36;
  const lamports = await ctx.connection.getMinimumBalanceForRentExemption(programSpace);
  const create = SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: address, lamports, space: programSpace, programId: BPF_LOADER_UPGRADEABLE });
  const deploy = new TransactionInstruction({
    programId: BPF_LOADER_UPGRADEABLE,
    data: Buffer.from(concat(u32le(2), u64le(elf.length))),
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: programDataAddress(address), isSigner: false, isWritable: true },
      { pubkey: address, isSigner: false, isWritable: true },
      { pubkey: buffer, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: payer, isSigner: true, isWritable: false },
    ],
  });
  progress("Deploying beacon v1");
  await sendTx(ctx.connection, ctx.wallet, [create, deploy], [program]);
  return address;
}

export async function beaconVersion(connection: Connection, program: PublicKey, payer: PublicKey) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const ping = new TransactionInstruction({ programId: program, keys: [], data: Buffer.alloc(0) });
  const tx = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(ping);
  const { value } = await connection.simulateTransaction(tx);
  if (value.err) throw new Error("Devnet could not run the beacon ping.");
  return value.logs?.find(line => /^Program log: beacon v[12]$/.test(line))?.slice(13);
}

export async function upgradeBeacon(ctx: BrowserCtx, vault: PublicKey, program: PublicKey, draft: BufferDraft, signer: FalconSigner, reject: boolean, progress: Progress, onAuthorization: (proof: FalconAuthorization) => void) {
  await assertDevnet(ctx.connection);
  const data = await ctx.connection.getAccountInfo(programDataAddress(program));
  const v1 = await beaconBytes("v1");
  if (!data?.owner.equals(BPF_LOADER_UPGRADEABLE) || !data.data.subarray(45, 45 + v1.length).equals(Buffer.from(v1))) {
    throw new Error("This upgrade is for the bundled beacon v1 demo. Deploy a demo beacon from Lock.");
  }
  if (decodeProgramData(data.data).authority !== vaultSignerAddress(vault).toBase58()) throw new Error("The selected vault no longer holds this beacon’s upgrade authority.");
  const elf = await beaconBytes("v2");
  const buffer = await writeBeaconBuffer(ctx, draft, elf, progress);
  const owner = ctx.wallet.publicKey;
  progress(reject ? "Sending the deliberately invalid signature" : "Upgrading to beacon v2");
  return runFalconAction(ctx, upgradeProgramSpec({ owner, vault, program, buffer, bufferHash: sha256(elf) }), signer, {
    beforeAction: [setBufferAuthorityIx(buffer, owner, vaultSignerAddress(vault))],
    skipPreflight: reject,
    onAuthorization,
  });
}

export async function createDemoMint(ctx: Ctx, mint: Keypair) {
  await assertDevnet(ctx.connection);
  const owner = ctx.wallet.publicKey;
  if (await ctx.connection.getAccountInfo(mint.publicKey)) return mint.publicKey;
  const lamports = await ctx.connection.getMinimumBalanceForRentExemption(MINT_SIZE);
  await sendTx(ctx.connection, ctx.wallet, [
    SystemProgram.createAccount({ fromPubkey: owner, newAccountPubkey: mint.publicKey, lamports, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    createInitializeMint2Instruction(mint.publicKey, 0, owner, null, TOKEN_PROGRAM_ID),
  ], [mint]);
  return mint.publicKey;
}

export async function mintDemoTokens(ctx: Ctx, vault: PublicKey, mint: PublicKey, amount: bigint, signer: FalconSigner, reject: boolean, onAuthorization: (proof: FalconAuthorization) => void): Promise<SentTx> {
  const owner = ctx.wallet.publicKey;
  const { authority, tokenProgram } = await readAuthority(ctx, mint, AuthorityKind.MintAuthority);
  if (!tokenProgram || authority !== vaultSignerAddress(vault).toBase58()) throw new Error("The selected vault no longer holds this mint authority.");
  const to = getAssociatedTokenAddressSync(mint, owner, false, tokenProgram);
  const createAccount = createAssociatedTokenAccountIdempotentInstruction(owner, to, owner, mint, tokenProgram, ASSOCIATED_TOKEN_PROGRAM_ID);
  const spec = mintToSpec({ owner, vault, mint, to, amount, tokenProgram });
  return runFalconAction(ctx, spec, signer, { beforeAction: [createAccount], skipPreflight: reject, onAuthorization });
}
