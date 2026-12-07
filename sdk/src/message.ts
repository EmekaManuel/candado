/**
 * Message format v1. Must match program/programs/candado/src/message.rs and docs/MESSAGE_FORMAT.md byte
 * for byte (checked against docs/message-vectors.json in test/message.test.ts).
 */
import { PublicKey } from "@solana/web3.js";
import { Action, DEVNET_GENESIS_HASH, PROGRAM_ID } from "./constants.js";
import { concat, sha256, u64le } from "./bytes.js";

/** "Candado_V1" + two NUL bytes = 12 bytes. */
export const DOMAIN_TAG = new Uint8Array([0x43, 0x61, 0x6e, 0x64, 0x61, 0x64, 0x6f, 0x5f, 0x56, 0x31, 0x00, 0x00]);
export const MESSAGE_LEN = 157;

/** sha256(canonical args || account_key_1 || account_key_2 || ...), keys in instruction order. */
export function argsHash(args: Uint8Array, accountKeys: (PublicKey | Uint8Array)[]): Uint8Array {
  return sha256(concat(args, ...accountKeys.map((k) => (k instanceof PublicKey ? k.toBytes() : k))));
}

export interface MessageParams {
  vault: PublicKey | Uint8Array;
  action: Action;
  nonce: bigint | number;
  expirySlot: bigint | number;
  argsHash: Uint8Array;
  /** Defaults to devnet (the only cluster the program accepts). */
  genesisHash?: PublicKey | Uint8Array;
  /** Defaults to the Candado program id. */
  programId?: PublicKey | Uint8Array;
}

const bytes = (k: PublicKey | Uint8Array) => (k instanceof PublicKey ? k.toBytes() : k);

export function buildMessage(p: MessageParams): Uint8Array {
  if (p.argsHash.length !== 32) throw new Error("argsHash must be 32 bytes");
  const genesis = bytes(p.genesisHash ?? new PublicKey(DEVNET_GENESIS_HASH));
  const program = bytes(p.programId ?? PROGRAM_ID);
  const vault = bytes(p.vault);
  if (genesis.length !== 32 || program.length !== 32 || vault.length !== 32) throw new Error("keys must be 32 bytes");
  const m = concat(DOMAIN_TAG, genesis, program, vault, new Uint8Array([p.action]), u64le(p.nonce), u64le(p.expirySlot), p.argsHash);
  if (m.length !== MESSAGE_LEN) throw new Error(`message is ${m.length} bytes, expected ${MESSAGE_LEN}`);
  return m;
}
