/**
 * Account decoders for the scanner. Every offset here comes from the owning program's source:
 *  - BPF Upgradeable Loader: UpgradeableLoaderState (bincode): u32 tag; Program{programdata};
 *    ProgramData{slot u64, Option<Pubkey>} -> option byte at 12, key at 13.
 *  - Loader v4: LoaderV4State (repr C): slot u64 @0, authority_address_or_next_version @8,
 *    status u64 @40 (0 Retracted, 1 Deployed, 2 Finalized). solana-loader-v4-interface 3.1.0.
 *  - SPL Token Mint (82 B): COption<Pubkey> mint_authority @0, supply u64 @36, decimals @44,
 *    is_initialized @45, COption<Pubkey> freeze_authority @46.
 *  - Token-2022: base mint padded to 165 B, AccountType u8 @165 (1 = Mint), then TLV from 166:
 *    u16 LE type, u16 LE length, value. ExtensionType order and struct layouts from
 *    solana-program/token-2022 `interface/src/extension` (authorities are MaybeNull<Address>,
 *    all-zero = none). TokenMetadata / TokenGroup: update_authority is the first 32 bytes.
 *  - Squads v4 Multisig (Anchor/Borsh), github.com/Squads-Protocol/v4
 *    programs/squads_multisig_program/src/state/multisig.rs.
 */
import { PublicKey } from "@solana/web3.js";
import { accountDiscriminator, toHex } from "../bytes.js";

export const LOADER_V4 = "LoaderV411111111111111111111111111111111111";
export const BPF_LOADER_2 = "BPFLoader2111111111111111111111111111111111";
export const BPF_LOADER_1 = "BPFLoader1111111111111111111111111111111111";
export const SQUADS_V4_PROGRAM_ID = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";

const key = (d: Uint8Array, o: number) => new PublicKey(d.subarray(o, o + 32)).toBase58();
const isZero = (d: Uint8Array) => d.every((x) => x === 0);
const maybeNull = (d: Uint8Array, o: number) => (d.length >= o + 32 && !isZero(d.subarray(o, o + 32)) ? key(d, o) : null);
const dv = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);

// ------------------------------------------------------------------------- program loaders
/** Program account of the upgradeable loader -> its ProgramData address. */
export function decodeUpgradeableProgram(data: Uint8Array): string | null {
  return data.length >= 36 && dv(data).getUint32(0, true) === 2 ? key(data, 4) : null;
}
/** ProgramData header (first 45 bytes are enough). */
export function decodeProgramData(data: Uint8Array): { slot: bigint; authority: string | null } {
  if (data.length < 13 || dv(data).getUint32(0, true) !== 3) throw new Error("not a ProgramData account");
  const slot = dv(data).getBigUint64(4, true);
  return { slot, authority: data[12] === 1 && data.length >= 45 ? key(data, 13) : null };
}
export function decodeLoaderV4(data: Uint8Array): { authority: string | null; status: "Retracted" | "Deployed" | "Finalized" } {
  if (data.length < 48) throw new Error("not a loader-v4 program");
  const s = Number(dv(data).getBigUint64(40, true));
  const status = s === 2 ? "Finalized" : s === 1 ? "Deployed" : "Retracted";
  return { authority: status === "Finalized" ? null : key(data, 8), status };
}

// ------------------------------------------------------------------------------------ mints
export interface ExtensionAuthority { role: string; can: string; critical: boolean; authority: string | null }
export interface DecodedMint {
  token2022: boolean;
  supply: bigint;
  decimals: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions: string[];
  extensionAuthorities: ExtensionAuthority[];
}

/** Token-2022 ExtensionType discriminants, in declaration order (u16). */
export const EXTENSION_NAMES = [
  "Uninitialized", "TransferFeeConfig", "TransferFeeAmount", "MintCloseAuthority", "ConfidentialTransferMint",
  "ConfidentialTransferAccount", "DefaultAccountState", "ImmutableOwner", "MemoTransfer", "NonTransferable",
  "InterestBearingConfig", "CpiGuard", "PermanentDelegate", "NonTransferableAccount", "TransferHook",
  "TransferHookAccount", "ConfidentialTransferFeeConfig", "ConfidentialTransferFeeAmount", "MetadataPointer",
  "TokenMetadata", "GroupPointer", "TokenGroup", "GroupMemberPointer", "TokenGroupMember", "ConfidentialMintBurn",
  "ScaledUiAmount", "Pausable", "PausableAccount", "PermissionedBurn",
] as const;

type F = { at: number; role: string; can: string; critical?: boolean };
/** Mint extensions that carry an authority: byte offset of each authority inside the extension value. */
const EXTENSION_AUTHORITIES: Record<number, F[]> = {
  1: [
    { at: 0, role: "transfer fee config authority", can: "can change the transfer fee" },
    { at: 32, role: "withdraw withheld authority", can: "can withdraw withheld transfer fees" },
  ],
  3: [{ at: 0, role: "close authority", can: "can close the mint once its supply is zero" }],
  4: [{ at: 0, role: "confidential transfer authority", can: "can change confidential-transfer settings and approve accounts" }],
  10: [{ at: 0, role: "interest rate authority", can: "can change the interest rate" }],
  12: [{ at: 0, role: "permanent delegate", can: "can transfer or burn tokens from any holder's account", critical: true }],
  14: [{ at: 0, role: "transfer hook authority", can: "can change the program that runs on every transfer" }],
  16: [{ at: 0, role: "confidential transfer fee authority", can: "can change confidential transfer-fee settings" }],
  18: [{ at: 0, role: "metadata pointer authority", can: "can point the mint at different metadata" }],
  19: [{ at: 0, role: "metadata update authority", can: "can change the token's name, symbol and URI" }],
  20: [{ at: 0, role: "group pointer authority", can: "can point the mint at a different group" }],
  21: [{ at: 0, role: "group update authority", can: "can change the token group's settings" }],
  22: [{ at: 0, role: "group member pointer authority", can: "can point the mint at a different group membership" }],
  25: [{ at: 0, role: "scaled UI amount authority", can: "can change the UI amount multiplier" }],
  26: [{ at: 0, role: "pause authority", can: "can pause all transfers, mints and burns" }],
  28: [{ at: 0, role: "permissioned burn authority", can: "must approve every burn" }],
};

const coption = (d: Uint8Array, o: number) => (dv(d).getUint32(o, true) === 1 ? key(d, o + 4) : null);

export function isMintAccount(owner: string, data: Uint8Array, tokenProgram: string, token2022Program: string): boolean {
  if (owner === tokenProgram) return data.length === 82;
  if (owner === token2022Program) return data.length === 82 || (data.length > 165 && data[165] === 1);
  return false;
}
export function isTokenAccount(owner: string, data: Uint8Array, tokenProgram: string, token2022Program: string): boolean {
  if (owner === tokenProgram) return data.length === 165;
  if (owner === token2022Program) return data.length === 165 || (data.length > 165 && data[165] === 2);
  return false;
}

export function decodeMint(data: Uint8Array, token2022: boolean): DecodedMint {
  if (data.length < 82) throw new Error("not a mint");
  const out: DecodedMint = {
    token2022,
    mintAuthority: coption(data, 0),
    supply: dv(data).getBigUint64(36, true),
    decimals: data[44]!,
    freezeAuthority: coption(data, 46),
    extensions: [],
    extensionAuthorities: [],
  };
  if (!token2022 || data.length <= 166) return out;
  let o = 166;
  while (o + 4 <= data.length) {
    const type = dv(data).getUint16(o, true), len = dv(data).getUint16(o + 2, true);
    if (type === 0) break; // Uninitialized: rest is padding
    const value = data.subarray(o + 4, o + 4 + len);
    out.extensions.push(EXTENSION_NAMES[type] ?? `Extension#${type}`);
    for (const f of EXTENSION_AUTHORITIES[type] ?? []) {
      out.extensionAuthorities.push({ role: f.role, can: f.can, critical: !!f.critical, authority: maybeNull(value, f.at) });
    }
    o += 4 + len;
  }
  return out;
}

// ---------------------------------------------------------------------------------- Squads v4
export const SQUADS_PERMISSIONS = { initiate: 1, vote: 2, execute: 4 } as const;
export interface SquadsMember { key: string; permissions: ("initiate" | "vote" | "execute")[] }
export interface SquadsMultisig {
  createKey: string;
  /** null when Pubkey::default() (autonomous multisig: config changes need a vote). */
  configAuthority: string | null;
  threshold: number;
  timeLockSecs: number;
  transactionIndex: bigint;
  members: SquadsMember[];
}
const MULTISIG_DISC = toHex(accountDiscriminator("Multisig"));

export function decodeSquadsMultisig(data: Uint8Array): SquadsMultisig {
  if (data.length < 8 + 32 + 32 + 2 + 4 + 8 + 8 + 1 + 1 + 4 || toHex(data.subarray(0, 8)) !== MULTISIG_DISC) {
    throw new Error("not a Squads v4 Multisig account");
  }
  const v = dv(data);
  let o = 8;
  const createKey = key(data, o); o += 32;
  const configAuthority = maybeNull(data, o); o += 32;
  const threshold = v.getUint16(o, true); o += 2;
  const timeLockSecs = v.getUint32(o, true); o += 4;
  const transactionIndex = v.getBigUint64(o, true); o += 8;
  o += 8; // stale_transaction_index
  if (data[o++] === 1) o += 32; // rent_collector: Option<Pubkey>
  o += 1; // bump
  const n = v.getUint32(o, true); o += 4;
  if (o + n * 33 > data.length) throw new Error("Squads multisig: member list out of bounds");
  const members: SquadsMember[] = [];
  for (let i = 0; i < n; i++, o += 33) {
    const mask = data[o + 32]!;
    members.push({
      key: key(data, o),
      permissions: (Object.keys(SQUADS_PERMISSIONS) as (keyof typeof SQUADS_PERMISSIONS)[]).filter((p) => mask & SQUADS_PERMISSIONS[p]),
    });
  }
  return { createKey, configAuthority, threshold, timeLockSecs, transactionIndex, members };
}
