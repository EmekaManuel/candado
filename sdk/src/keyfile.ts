/**
 * Encrypted Falcon key file: scrypt (KDF) + AES-256-GCM. The public key is the AAD, so swapping it
 * breaks decryption. Works in Node and the browser (@noble, no native deps).
 */
import { gcm } from "@noble/ciphers/aes.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import { enc, fromHex, sha256, toHex } from "./bytes.js";
import { FalconKeypair, type FalconWasmOptions } from "./falcon.js";

export interface FalconKeyFile {
  type: "candado-falcon512-key";
  version: 1;
  publicKey: string; // hex, 897 bytes
  publicKeyHash: string; // hex sha256(publicKey)
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: { name: "aes-256-gcm"; nonce: string };
  ciphertext: string; // hex (secret key || 16-byte tag)
}

/** N = 2^16, r = 8, p = 1: ~64 MiB, ~0.5-2 s. Strong enough for a passphrase-protected file. */
export const DEFAULT_SCRYPT = { N: 1 << 16, r: 8, p: 1 };

const derive = (passphrase: string, salt: Uint8Array, k: { N: number; r: number; p: number }) =>
  scrypt(enc.encode(passphrase.normalize("NFKC")), salt, { ...k, dkLen: 32, maxmem: 2 ** 30 });

export function encryptFalconKey(kp: FalconKeypair, passphrase: string, params = DEFAULT_SCRYPT): FalconKeyFile {
  if (passphrase.length < 8) throw new Error("passphrase must be at least 8 characters");
  const rnd = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
  const salt = rnd(16), nonce = rnd(12);
  const key = derive(passphrase, salt, params);
  const ct = gcm(key, nonce, kp.publicKey).encrypt(kp.exportSecretKey());
  key.fill(0);
  return {
    type: "candado-falcon512-key",
    version: 1,
    publicKey: toHex(kp.publicKey),
    publicKeyHash: toHex(sha256(kp.publicKey)),
    kdf: { name: "scrypt", ...params, salt: toHex(salt) },
    cipher: { name: "aes-256-gcm", nonce: toHex(nonce) },
    ciphertext: toHex(ct),
  };
}

export async function decryptFalconKey(file: FalconKeyFile, passphrase: string, opts?: FalconWasmOptions): Promise<FalconKeypair> {
  if (file.type !== "candado-falcon512-key" || file.version !== 1) throw new Error("not a Candado Falcon key file (v1)");
  if (file.kdf.name !== "scrypt" || file.cipher.name !== "aes-256-gcm") throw new Error("unsupported key file algorithms");
  const pk = fromHex(file.publicKey);
  if (toHex(sha256(pk)) !== file.publicKeyHash) throw new Error("key file public key hash mismatch");
  const key = derive(passphrase, fromHex(file.kdf.salt), file.kdf);
  let sk: Uint8Array;
  try {
    sk = gcm(key, fromHex(file.cipher.nonce), pk).decrypt(fromHex(file.ciphertext));
  } catch {
    throw new Error("wrong passphrase or corrupted key file");
  } finally {
    key.fill(0);
  }
  return FalconKeypair.fromSecretKey(sk, pk, opts);
}
