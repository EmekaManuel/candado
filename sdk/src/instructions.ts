/**
 * Instruction builders for every Candado instruction. Each returns the full instruction list for one
 * transaction, including a ComputeBudget limit where one fits (see COMPUTE_UNITS).
 *
 * Falcon-gated builders take an `auth` = { signer, nonce, expirySlot }: they rebuild exactly the
 * (action, args, account keys) the program hashes (docs/MESSAGE_FORMAT.md), sign the 157-byte message,
 * and append nonce, expiry and the 666-byte signature to the instruction data.
 */
import { AccountMeta, ComputeBudgetProgram, PublicKey, SYSVAR_CLOCK_PUBKEY, SYSVAR_RENT_PUBKEY, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { concat, i64le, ixDiscriminator, u32le, u64le, sha256 } from "./bytes.js";
import { Action, AuthorityKind, BPF_LOADER_UPGRADEABLE, COMPUTE_UNITS, FALCON_PUBKEY_LEN, PROGRAM_ID, TOKEN_PROGRAM_ID } from "./constants.js";
import type { FalconSigner } from "./falcon.js";
import { argsHash, buildMessage } from "./message.js";
import { authorityRecordAddress, programDataAddress, stagedKeyAddress, vaultSignerAddress } from "./pda.js";

export interface FalconAuth {
  signer: FalconSigner;
  /** Must equal the vault's current nonce. */
  nonce: bigint | number;
  /** Signature is rejected after this slot. */
  expirySlot: bigint | number;
}

const w = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: true });
const r = (pubkey: PublicKey, isSigner = false): AccountMeta => ({ pubkey, isSigner, isWritable: false });

function withBudget(name: string, ix: TransactionInstruction): TransactionInstruction[] {
  const units = COMPUTE_UNITS[name];
  if (units === undefined) throw new Error(`no compute budget entry for ${name}`);
  return units === null ? [ix] : [ComputeBudgetProgram.setComputeUnitLimit({ units }), ix];
}
const plain = (name: string, data: Uint8Array, keys: AccountMeta[]) =>
  withBudget(name, new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.from(concat(ixDiscriminator(name), data)) }));

/** What the program will hash for one Falcon action. */
export interface FalconActionSpec {
  name: string;
  action: Action;
  vault: PublicKey;
  /** canonical args hashed into args_hash */
  args: Uint8Array;
  /** account keys hashed into args_hash, in order */
  hashedKeys: PublicKey[];
  /** Borsh args placed before (nonce, expiry, sig) in instruction data */
  dataArgs: Uint8Array;
  accounts: AccountMeta[];
}

export function messageFor(spec: FalconActionSpec, nonce: bigint | number, expirySlot: bigint | number): Uint8Array {
  return buildMessage({ vault: spec.vault, action: spec.action, nonce, expirySlot, argsHash: argsHash(spec.args, spec.hashedKeys) });
}

export async function falconInstruction(spec: FalconActionSpec, auth: FalconAuth): Promise<TransactionInstruction[]> {
  const sig = await auth.signer.sign(messageFor(spec, auth.nonce, auth.expirySlot));
  const data = concat(ixDiscriminator(spec.name), spec.dataArgs, u64le(auth.nonce), u64le(auth.expirySlot), sig);
  return withBudget(spec.name, new TransactionInstruction({ programId: PROGRAM_ID, keys: spec.accounts, data: Buffer.from(data) }));
}

// ------------------------------------------------------------------------------- vault lifecycle

export function createVaultIx(p: {
  owner: PublicKey; vault: PublicKey; vaultId: bigint | number; falconPublicKey: Uint8Array;
  recoveryDelaySecs: number; label?: string; demo?: boolean;
}): TransactionInstruction[] {
  if (p.falconPublicKey.length !== FALCON_PUBKEY_LEN) throw new Error("Falcon public key must be 897 bytes");
  const label = new Uint8Array(32);
  label.set(new TextEncoder().encode(p.label ?? "").subarray(0, 32));
  return plain("create_vault",
    concat(u64le(p.vaultId), u32le(p.falconPublicKey.length), p.falconPublicKey, i64le(p.recoveryDelaySecs), label, new Uint8Array([p.demo ? 1 : 0])),
    [w(p.owner, true), w(p.vault), r(SystemProgram.programId)]);
}

export const activateVaultSpec = (p: { owner: PublicKey; vault: PublicKey }): FalconActionSpec => ({
  name: "activate_vault", action: Action.Init, vault: p.vault, args: new Uint8Array(), hashedKeys: [p.owner, p.vault],
  dataArgs: new Uint8Array(), accounts: [r(p.owner, true), w(p.vault)],
});

export function registerAuthorityIx(p: { owner: PublicKey; vault: PublicKey; asset: PublicKey; kind: AuthorityKind }): TransactionInstruction[] {
  const pd = p.kind === AuthorityKind.ProgramUpgrade ? programDataAddress(p.asset) : PROGRAM_ID; // program id = None
  return plain("register_authority", new Uint8Array([p.kind]), [
    w(p.owner, true), r(p.vault), r(vaultSignerAddress(p.vault)), r(p.asset), r(pd),
    w(authorityRecordAddress(p.vault, p.asset, p.kind)), r(SystemProgram.programId),
  ]);
}

// ------------------------------------------------------------------------------- program actions

/** bufferHash is the SHA-256 of the complete loader buffer payload, without its 37-byte header. */
export function upgradeProgramSpec(p: { owner: PublicKey; vault: PublicKey; program: PublicKey; buffer: PublicKey; bufferHash: Uint8Array; spill?: PublicKey }): FalconActionSpec {
  if (p.bufferHash.length !== 32) throw new Error("upgrade buffer SHA-256 must be 32 bytes");
  const vs = vaultSignerAddress(p.vault), pd = programDataAddress(p.program), spill = p.spill ?? p.owner;
  return {
    name: "upgrade_program", action: Action.Upgrade, vault: p.vault, args: p.bufferHash.slice(),
    hashedKeys: [p.owner, p.vault, vs, p.program, pd, p.buffer, spill], dataArgs: new Uint8Array(),
    accounts: [w(p.owner, true), w(p.vault), r(vs), w(p.program), w(pd), w(p.buffer), w(spill, spill.equals(p.owner)),
      r(SYSVAR_RENT_PUBKEY), r(SYSVAR_CLOCK_PUBKEY), r(BPF_LOADER_UPGRADEABLE)],
  };
}

/** newAuthority null = make the program immutable (explicit). */
export function setProgramAuthoritySpec(p: { owner: PublicKey; vault: PublicKey; program: PublicKey; newAuthority: PublicKey | null }): FalconActionSpec {
  const vs = vaultSignerAddress(p.vault), pd = programDataAddress(p.program);
  const flag = new Uint8Array([p.newAuthority ? 0 : 1]);
  return {
    name: "set_program_authority", action: Action.SetProgramAuthority, vault: p.vault, args: flag,
    hashedKeys: [p.owner, p.vault, vs, p.program, pd, ...(p.newAuthority ? [p.newAuthority] : [])], dataArgs: flag,
    accounts: [r(p.owner, true), w(p.vault), r(vs), r(p.program), w(pd), r(p.newAuthority ?? PROGRAM_ID), r(BPF_LOADER_UPGRADEABLE)],
  };
}

// --------------------------------------------------------------------------------- token actions

export function mintToSpec(p: { owner: PublicKey; vault: PublicKey; mint: PublicKey; to: PublicKey; amount: bigint | number; tokenProgram?: PublicKey }): FalconActionSpec {
  const vs = vaultSignerAddress(p.vault), tp = p.tokenProgram ?? TOKEN_PROGRAM_ID, amt = u64le(p.amount);
  return {
    name: "mint_to", action: Action.MintTo, vault: p.vault, args: amt, hashedKeys: [p.owner, p.vault, vs, p.mint, p.to, tp],
    dataArgs: amt, accounts: [r(p.owner, true), w(p.vault), r(vs), w(p.mint), w(p.to), r(tp)],
  };
}

export function setMintAuthoritySpec(p: {
  owner: PublicKey; vault: PublicKey; mint: PublicKey; kind: AuthorityKind.MintAuthority | AuthorityKind.FreezeAuthority;
  newAuthority: PublicKey | null; tokenProgram?: PublicKey;
}): FalconActionSpec {
  const vs = vaultSignerAddress(p.vault), tp = p.tokenProgram ?? TOKEN_PROGRAM_ID;
  const args = concat(new Uint8Array([p.kind]), p.newAuthority ? concat(new Uint8Array([1]), p.newAuthority.toBytes()) : new Uint8Array([0]));
  return {
    name: "set_mint_authority", action: Action.SetMintAuthority, vault: p.vault, args, hashedKeys: [p.owner, p.vault, vs, p.mint, tp],
    dataArgs: args, accounts: [r(p.owner, true), w(p.vault), r(vs), w(p.mint), r(tp)],
  };
}

export function transferSolSpec(p: { owner: PublicKey; vault: PublicKey; to: PublicKey; lamports: bigint | number }): FalconActionSpec {
  const vs = vaultSignerAddress(p.vault), amt = u64le(p.lamports);
  return {
    name: "transfer_sol", action: Action.TransferSol, vault: p.vault, args: amt, hashedKeys: [p.owner, p.vault, vs, p.to],
    dataArgs: amt, accounts: [r(p.owner, true), w(p.vault), w(vs), w(p.to), r(SystemProgram.programId)],
  };
}

export function transferTokenSpec(p: {
  owner: PublicKey; vault: PublicKey; mint: PublicKey; from: PublicKey; to: PublicKey; amount: bigint | number; tokenProgram?: PublicKey;
}): FalconActionSpec {
  const vs = vaultSignerAddress(p.vault), tp = p.tokenProgram ?? TOKEN_PROGRAM_ID, amt = u64le(p.amount);
  return {
    name: "transfer_token", action: Action.TransferToken, vault: p.vault, args: amt,
    hashedKeys: [p.owner, p.vault, vs, p.mint, p.from, p.to, tp], dataArgs: amt,
    accounts: [r(p.owner, true), w(p.vault), r(vs), r(p.mint), w(p.from), w(p.to), r(tp)],
  };
}

// ------------------------------------------------------------------------- recovery and rotation

/** Falcon only; `payer` is any fee payer and is not hashed. */
export function initRecoverySpec(p: { payer: PublicKey; vault: PublicKey; newOwner: PublicKey }): FalconActionSpec {
  return {
    name: "init_recovery", action: Action.InitRecovery, vault: p.vault, args: p.newOwner.toBytes(), hashedKeys: [p.vault],
    dataArgs: p.newOwner.toBytes(), accounts: [r(p.payer, true), w(p.vault)],
  };
}
export const cancelRecoveryIx = (p: { owner: PublicKey; vault: PublicKey }) => plain("cancel_recovery", new Uint8Array(), [r(p.owner, true), w(p.vault)]);
export const completeRecoveryIx = (p: { payer: PublicKey; vault: PublicKey }) => plain("complete_recovery", new Uint8Array(), [r(p.payer, true), w(p.vault)]);

export function rotateOwnerSpec(p: { owner: PublicKey; vault: PublicKey; newOwner: PublicKey }): FalconActionSpec {
  return {
    name: "rotate_owner", action: Action.RotateOwner, vault: p.vault, args: p.newOwner.toBytes(), hashedKeys: [p.owner, p.vault],
    dataArgs: p.newOwner.toBytes(), accounts: [r(p.owner, true), w(p.vault)],
  };
}

export function stageFalconKeyIx(p: { owner: PublicKey; vault: PublicKey; newFalconPublicKey: Uint8Array }): TransactionInstruction[] {
  return plain("stage_falcon_key", concat(u32le(p.newFalconPublicKey.length), p.newFalconPublicKey),
    [w(p.owner, true), r(p.vault), w(stagedKeyAddress(p.vault)), r(SystemProgram.programId)]);
}
function rotationSpec(name: "rotate_falcon_key" | "activate_rotated_key", phase: number, p: { owner: PublicKey; vault: PublicKey; newFalconPublicKey: Uint8Array }): FalconActionSpec {
  const staged = stagedKeyAddress(p.vault);
  return {
    name, action: Action.RotateFalcon, vault: p.vault, args: concat(sha256(p.newFalconPublicKey), new Uint8Array([phase])),
    hashedKeys: [p.owner, p.vault, staged], dataArgs: new Uint8Array(), accounts: [w(p.owner, true), w(p.vault), w(staged)],
  };
}
/** Signed by the CURRENT (old) Falcon key. */
export const rotateFalconKeySpec = (p: { owner: PublicKey; vault: PublicKey; newFalconPublicKey: Uint8Array }) => rotationSpec("rotate_falcon_key", 0, p);
/** Signed by the NEW Falcon key (proof of possession). */
export const activateRotatedKeySpec = (p: { owner: PublicKey; vault: PublicKey; newFalconPublicKey: Uint8Array }) => rotationSpec("activate_rotated_key", 1, p);
