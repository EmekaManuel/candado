/** High-level flows: what the CLI and the web app call. Every flow checks it is talking to devnet. */
import { Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { argsHash } from "./message.js";
import { toHex } from "./bytes.js";
import { AuthorityKind, DEFAULT_EXPIRY_SLOTS, MIN_DEMO_RECOVERY_DELAY_SECS, MIN_RECOVERY_DELAY_SECS, TOKEN_PROGRAM_ID } from "./constants.js";
import { createBufferIxs, readUpgradeBufferHash, setBufferAuthorityIx, setUpgradeAuthorityIx, splSetAuthorityIx, writeBufferIx } from "./external.js";
import type { FalconSigner } from "./falcon.js";
import {
  activateRotatedKeySpec, activateVaultSpec, cancelRecoveryIx, completeRecoveryIx, createVaultIx, FalconActionSpec, falconInstruction,
  initRecoverySpec, mintToSpec, registerAuthorityIx, rotateFalconKeySpec, rotateOwnerSpec, setMintAuthoritySpec,
  setProgramAuthoritySpec, stageFalconKeyIx, transferSolSpec, transferTokenSpec, upgradeProgramSpec,
} from "./instructions.js";
import { vaultAddress, vaultSignerAddress } from "./pda.js";
import { assertDevnet, sendTx, SentTx, simulateTx, Simulated, Wallet } from "./tx.js";
import { fetchVault, VaultState } from "./vault.js";

export interface Ctx { connection: Connection; wallet: Wallet }
export interface FalconAuthorization { nonce: bigint; expirySlot: bigint; accountsHash: string }

async function requireVault(connection: Connection, vault: PublicKey): Promise<VaultState> {
  const v = await fetchVault(connection, vault);
  if (!v) throw new Error(`no Candado vault at ${vault.toBase58()}`);
  return v;
}
async function auth(connection: Connection, vault: PublicKey, signer: FalconSigner, nonce?: bigint) {
  const n = nonce ?? (await requireVault(connection, vault)).nonce;
  const slot = await connection.getSlot("confirmed");
  return { signer, nonce: n, expirySlot: BigInt(slot + DEFAULT_EXPIRY_SLOTS) };
}
/** Sign and send one Falcon-gated action at the vault's current nonce. */
export async function runFalconAction(ctx: Ctx, spec: FalconActionSpec, signer: FalconSigner, options?: {
  beforeAction?: TransactionInstruction[];
  skipPreflight?: boolean;
  onAuthorization?: (authorization: FalconAuthorization) => void;
}): Promise<SentTx> {
  await assertDevnet(ctx.connection);
  const authorization = await auth(ctx.connection, spec.vault, signer);
  options?.onAuthorization?.({ nonce: authorization.nonce, expirySlot: authorization.expirySlot, accountsHash: toHex(argsHash(spec.args, spec.hashedKeys)) });
  const instructions = await falconInstruction(spec, authorization);
  const action = instructions.pop()!;
  return sendTx(ctx.connection, ctx.wallet, [...instructions, ...(options?.beforeAction ?? []), action], [], { skipPreflight: options?.skipPreflight });
}
/** Same, but only simulate. */
export async function simulateFalconAction(ctx: Ctx, spec: FalconActionSpec, signer: FalconSigner): Promise<Simulated> {
  return simulateTx(ctx.connection, ctx.wallet, await falconInstruction(spec, await auth(ctx.connection, spec.vault, signer)));
}

// --------------------------------------------------------------------------------------- vault

export async function createAndActivateVault(ctx: Ctx, p: {
  falcon: FalconSigner; vaultId?: bigint | number; recoveryDelaySecs?: number; label?: string; demo?: boolean;
}): Promise<{ vault: PublicKey; vaultSigner: PublicKey; create: SentTx; activate: SentTx }> {
  await assertDevnet(ctx.connection);
  const owner = ctx.wallet.publicKey, vaultId = p.vaultId ?? 1;
  const delay = p.recoveryDelaySecs ?? (p.demo ? MIN_DEMO_RECOVERY_DELAY_SECS : MIN_RECOVERY_DELAY_SECS);
  const vault = vaultAddress(owner, vaultId);
  if (await ctx.connection.getAccountInfo(vault)) throw new Error(`vault ${vault.toBase58()} already exists (use another vault id)`);
  // 1. create: the 897-byte key goes in its own tx (no room for a signature too)
  const create = await sendTx(ctx.connection, ctx.wallet, createVaultIx({ owner, vault, vaultId, falconPublicKey: p.falcon.publicKey, recoveryDelaySecs: delay, label: p.label, demo: p.demo }));
  // 2. activate: proof of possession (Falcon signature over INIT)
  const activate = await sendTx(ctx.connection, ctx.wallet, await falconInstruction(activateVaultSpec({ owner, vault }), await auth(ctx.connection, vault, p.falcon, 0n)));
  return { vault, vaultSigner: vaultSignerAddress(vault), create, activate };
}

// ---------------------------------------------------------------------------------------- lock

/** Move a program's upgrade authority (held by the wallet) to the vault signer and register it, in one tx. */
export async function lockProgram(ctx: Ctx, p: { vault: PublicKey; program: PublicKey }): Promise<SentTx> {
  const owner = ctx.wallet.publicKey, vs = vaultSignerAddress(p.vault);
  const [budget, register] = registerAuthorityIx({ owner, vault: p.vault, asset: p.program, kind: AuthorityKind.ProgramUpgrade }) as [TransactionInstruction, TransactionInstruction];
  return sendTx(ctx.connection, ctx.wallet, [budget, setUpgradeAuthorityIx(p.program, owner, vs), register]);
}
/** Move a mint's mint or freeze authority (held by the wallet) to the vault signer and register it. */
export async function lockMint(ctx: Ctx, p: { vault: PublicKey; mint: PublicKey; kind: AuthorityKind.MintAuthority | AuthorityKind.FreezeAuthority; tokenProgram?: PublicKey }): Promise<SentTx> {
  const owner = ctx.wallet.publicKey, vs = vaultSignerAddress(p.vault);
  const [budget, register] = registerAuthorityIx({ owner, vault: p.vault, asset: p.mint, kind: p.kind }) as [TransactionInstruction, TransactionInstruction];
  const t = p.kind === AuthorityKind.MintAuthority ? 0 : 1;
  return sendTx(ctx.connection, ctx.wallet, [budget, splSetAuthorityIx(p.mint, owner, t, vs, p.tokenProgram ?? TOKEN_PROGRAM_ID), register]);
}

// ------------------------------------------------------------------------------------- upgrade

/**
 * Write an ELF into a new loader buffer (the wallet signs the writes), then hand the buffer to the
 * vault signer: the loader requires buffer authority == program upgrade authority == signer.
 */
export async function writeBufferForVault(ctx: Ctx, p: { vault: PublicKey; elf: Uint8Array; chunkSize?: number; onProgress?: (done: number, total: number) => void }): Promise<PublicKey> {
  const owner = ctx.wallet.publicKey, buffer = Keypair.generate(), chunk = p.chunkSize ?? 900;
  await sendTx(ctx.connection, ctx.wallet, await createBufferIxs(ctx.connection, owner, buffer.publicKey, owner, p.elf.length), [buffer]);
  const total = Math.ceil(p.elf.length / chunk);
  for (let i = 0; i < total; i++) {
    const off = i * chunk;
    for (let attempt = 0; ; attempt++) {
      try { await sendTx(ctx.connection, ctx.wallet, [writeBufferIx(buffer.publicKey, owner, off, p.elf.subarray(off, off + chunk))]); break; }
      catch (e) { if (attempt >= 4) throw e; await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); }
    }
    p.onProgress?.(i + 1, total);
  }
  await sendTx(ctx.connection, ctx.wallet, [setBufferAuthorityIx(buffer.publicKey, owner, vaultSignerAddress(p.vault))]);
  return buffer.publicKey;
}

export async function upgradeProgram(ctx: Ctx, p: { vault: PublicKey; program: PublicKey; buffer: PublicKey; bufferHash?: Uint8Array; falcon: FalconSigner }) {
  await assertDevnet(ctx.connection);
  const bufferHash = p.bufferHash ?? await readUpgradeBufferHash(ctx.connection, p.buffer);
  return runFalconAction(ctx, upgradeProgramSpec({ owner: ctx.wallet.publicKey, ...p, bufferHash }), p.falcon);
}

export const setProgramAuthority = (ctx: Ctx, p: { vault: PublicKey; program: PublicKey; newAuthority: PublicKey | null; falcon: FalconSigner }) =>
  runFalconAction(ctx, setProgramAuthoritySpec({ owner: ctx.wallet.publicKey, ...p }), p.falcon);

// -------------------------------------------------------------------------------------- tokens

export const mintTo = (ctx: Ctx, p: { vault: PublicKey; mint: PublicKey; to: PublicKey; amount: bigint | number; tokenProgram?: PublicKey; falcon: FalconSigner }) =>
  runFalconAction(ctx, mintToSpec({ owner: ctx.wallet.publicKey, ...p }), p.falcon);
export const setMintAuthority = (ctx: Ctx, p: { vault: PublicKey; mint: PublicKey; kind: AuthorityKind.MintAuthority | AuthorityKind.FreezeAuthority; newAuthority: PublicKey | null; tokenProgram?: PublicKey; falcon: FalconSigner }) =>
  runFalconAction(ctx, setMintAuthoritySpec({ owner: ctx.wallet.publicKey, ...p }), p.falcon);
export const transferSol = (ctx: Ctx, p: { vault: PublicKey; to: PublicKey; lamports: bigint | number; falcon: FalconSigner }) =>
  runFalconAction(ctx, transferSolSpec({ owner: ctx.wallet.publicKey, ...p }), p.falcon);
export const transferToken = (ctx: Ctx, p: { vault: PublicKey; mint: PublicKey; from: PublicKey; to: PublicKey; amount: bigint | number; tokenProgram?: PublicKey; falcon: FalconSigner }) =>
  runFalconAction(ctx, transferTokenSpec({ owner: ctx.wallet.publicKey, ...p }), p.falcon);

// ------------------------------------------------------------------------------------ recovery

/** Falcon only: the wallet here is just the fee payer. */
export const startRecovery = (ctx: Ctx, p: { vault: PublicKey; newOwner: PublicKey; falcon: FalconSigner }) =>
  runFalconAction(ctx, initRecoverySpec({ payer: ctx.wallet.publicKey, vault: p.vault, newOwner: p.newOwner }), p.falcon);
/** Current owner only, before the onchain recovery deadline. */
export const cancelRecovery = (ctx: Ctx, p: { vault: PublicKey }) => sendTx(ctx.connection, ctx.wallet, cancelRecoveryIx({ owner: ctx.wallet.publicKey, vault: p.vault }));
/** Anyone, after the delay. */
export const completeRecovery = (ctx: Ctx, p: { vault: PublicKey }) => sendTx(ctx.connection, ctx.wallet, completeRecoveryIx({ payer: ctx.wallet.publicKey, vault: p.vault }));

// ------------------------------------------------------------------------------------ rotation

export const rotateOwner = (ctx: Ctx, p: { vault: PublicKey; newOwner: PublicKey; falcon: FalconSigner }) =>
  runFalconAction(ctx, rotateOwnerSpec({ owner: ctx.wallet.publicKey, vault: p.vault, newOwner: p.newOwner }), p.falcon);

/** Three txs: stage the new key, approve it with the old key, prove possession with the new key. */
export async function rotateFalconKey(ctx: Ctx, p: { vault: PublicKey; oldFalcon: FalconSigner; newFalcon: FalconSigner }) {
  const base = { owner: ctx.wallet.publicKey, vault: p.vault, newFalconPublicKey: p.newFalcon.publicKey };
  const stage = await sendTx(ctx.connection, ctx.wallet, stageFalconKeyIx(base));
  const approve = await runFalconAction(ctx, rotateFalconKeySpec(base), p.oldFalcon);
  const activate = await runFalconAction(ctx, activateRotatedKeySpec(base), p.newFalcon);
  return { stage, approve, activate };
}
