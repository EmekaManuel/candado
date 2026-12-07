/** Instructions for other programs used by the flows: upgradeable loader and SPL Token. */
import { AccountMeta, Connection, Keypair, PublicKey, SYSVAR_RENT_PUBKEY, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { concat, sha256, u32le, u64le } from "./bytes.js";
import { BPF_LOADER_UPGRADEABLE, TOKEN_PROGRAM_ID } from "./constants.js";
import { programDataAddress } from "./pda.js";

const loaderIx = (keys: AccountMeta[], data: Uint8Array) => new TransactionInstruction({ programId: BPF_LOADER_UPGRADEABLE, keys, data: Buffer.from(data) });

/** Loader v3 SetAuthority on a program (current authority signs; new authority need not). */
export const setUpgradeAuthorityIx = (program: PublicKey, current: PublicKey, next: PublicKey) =>
  loaderIx([{ pubkey: programDataAddress(program), isSigner: false, isWritable: true }, { pubkey: current, isSigner: true, isWritable: false },
    { pubkey: next, isSigner: false, isWritable: false }], u32le(4));
export const setBufferAuthorityIx = (buffer: PublicKey, current: PublicKey, next: PublicKey) =>
  loaderIx([{ pubkey: buffer, isSigner: false, isWritable: true }, { pubkey: current, isSigner: true, isWritable: false },
    { pubkey: next, isSigner: false, isWritable: false }], u32le(4));

export const BUFFER_HEADER_LEN = 37; // u32 tag + Option<Pubkey>

/** SHA-256 of the complete payload returned by this RPC. Prefer hashing the reviewed ELF locally. */
export async function readUpgradeBufferHash(connection: Connection, buffer: PublicKey): Promise<Uint8Array> {
  const account = await connection.getAccountInfo(buffer, "confirmed");
  if (!account?.owner.equals(BPF_LOADER_UPGRADEABLE) || account.data.length <= BUFFER_HEADER_LEN ||
      account.data.readUInt32LE(0) !== 1 || account.data[4] !== 1) {
    throw new Error("Expected an initialized upgradeable loader buffer with an authority and payload");
  }
  return sha256(account.data.subarray(BUFFER_HEADER_LEN));
}

/** Instructions to create + initialize a buffer account of `elfLen` bytes owned by the loader. */
export async function createBufferIxs(connection: Connection, payer: PublicKey, buffer: PublicKey, authority: PublicKey, elfLen: number) {
  const space = BUFFER_HEADER_LEN + elfLen;
  const lamports = await connection.getMinimumBalanceForRentExemption(space);
  return [
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: buffer, lamports, space, programId: BPF_LOADER_UPGRADEABLE }),
    loaderIx([{ pubkey: buffer, isSigner: false, isWritable: true }, { pubkey: authority, isSigner: false, isWritable: false }], u32le(0)),
  ];
}
/** Loader Write: u32 tag 1, u32 offset, bincode Vec<u8> (u64 length + bytes). */
export const writeBufferIx = (buffer: PublicKey, authority: PublicKey, offset: number, bytes: Uint8Array) =>
  loaderIx([{ pubkey: buffer, isSigner: false, isWritable: true }, { pubkey: authority, isSigner: true, isWritable: false }],
    concat(u32le(1), u32le(offset), u64le(bytes.length), bytes));
export const newBufferKeypair = () => Keypair.generate();

/** SPL Token SetAuthority: tag 6, authority type (0 MintTokens, 1 FreezeAccount), COption<Pubkey>. */
export function splSetAuthorityIx(mint: PublicKey, current: PublicKey, authorityType: 0 | 1, next: PublicKey | null, tokenProgram = TOKEN_PROGRAM_ID) {
  const data = concat(new Uint8Array([6, authorityType]), next ? concat(new Uint8Array([1]), next.toBytes()) : new Uint8Array([0]));
  return new TransactionInstruction({ programId: tokenProgram, data: Buffer.from(data), keys: [
    { pubkey: mint, isSigner: false, isWritable: true }, { pubkey: current, isSigner: true, isWritable: false }] });
}
export { SYSVAR_RENT_PUBKEY };
