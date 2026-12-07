/** Borsh decoding of the Vault account (fields after pending_recovery move while a recovery is pending). */
import { Connection, PublicKey } from "@solana/web3.js";
import { accountDiscriminator, toHex } from "./bytes.js";
import { PROGRAM_ID } from "./constants.js";

export interface PendingRecovery { newOwner: PublicKey; newFalconHash: Uint8Array | null; etaUnix: bigint }
export interface VaultState {
  address: PublicKey;
  owner: PublicKey;
  falconPubkeyHash: Uint8Array;
  status: "Pending" | "Active";
  nonce: bigint;
  recoveryDelaySecs: bigint;
  pendingRecovery: PendingRecovery | null;
  label: string;
  vaultId: bigint;
  bump: number;
  signerBump: number;
  demo: boolean;
}

const VAULT_DISC = accountDiscriminator("Vault");

export function decodeVault(address: PublicKey, data: Uint8Array): VaultState {
  if (data.length < 8 || toHex(data.subarray(0, 8)) !== toHex(VAULT_DISC)) throw new Error("not a Candado Vault account");
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 8;
  const pk = () => { const k = new PublicKey(data.subarray(o, o + 32)); o += 32; return k; };
  const bytes = (n: number) => { const b = data.slice(o, o + n); o += n; return b; };
  const u8 = () => data[o++]!;
  const u64 = () => { const v = dv.getBigUint64(o, true); o += 8; return v; };
  const i64 = () => { const v = dv.getBigInt64(o, true); o += 8; return v; };

  const owner = pk();
  o += 1024; // falcon_prepared
  const falconPubkeyHash = bytes(32);
  const status = u8() === 1 ? "Active" : "Pending";
  const nonce = u64();
  const recoveryDelaySecs = i64();
  let pendingRecovery: PendingRecovery | null = null;
  if (u8() === 1) {
    const newOwner = pk();
    const newFalconHash = u8() === 1 ? bytes(32) : null;
    pendingRecovery = { newOwner, newFalconHash, etaUnix: i64() };
  }
  const labelBytes = bytes(32);
  const vaultId = u64();
  const bump = u8(), signerBump = u8();
  const demo = u8() === 1;
  const end = labelBytes.indexOf(0);
  const label = new TextDecoder().decode(end < 0 ? labelBytes : labelBytes.subarray(0, end));
  return { address, owner, falconPubkeyHash, status, nonce, recoveryDelaySecs, pendingRecovery, label, vaultId, bump, signerBump, demo };
}

export async function fetchVault(connection: Connection, address: PublicKey): Promise<VaultState | null> {
  const acc = await connection.getAccountInfo(address, "confirmed");
  if (!acc) return null;
  if (!acc.owner.equals(PROGRAM_ID)) throw new Error(`${address.toBase58()} is not owned by the Candado program`);
  return decodeVault(address, acc.data);
}
