/**
 * Falcon-512 signing via falcon512-js (the reference Falcon C code compiled to WASM), the JS signer
 * chosen in the Prompt 1 spike: 1,000/1,000 of its signatures verified with solana_falcon512.
 * Candado never implements Falcon itself.
 */
// @ts-ignore - CommonJS Emscripten module without types
import createFalconModule from "falcon512-js/falcon/falcon.min.js";
import { FALCON_PUBKEY_LEN, FALCON_SIG_HEADER, FALCON_SIG_LEN } from "./constants.js";
import { sha256 } from "./bytes.js";

/** Anything that can produce a 666-byte, zero-padded compressed Falcon-512 signature. */
export interface FalconSigner {
  readonly publicKey: Uint8Array;
  sign(message: Uint8Array): Promise<Uint8Array>;
}

interface FalconWasm {
  keypair(seed: Uint8Array): { publicKey: Uint8Array; privateKey: Uint8Array };
  sign(data: Uint8Array, sk: Uint8Array, seed: Uint8Array): Uint8Array;
  verify(data: Uint8Array, sig: Uint8Array, pk: Uint8Array): boolean;
}
/** Browser bundlers: pass `wasmBinary` (bytes of falcon512-js/falcon/falcon.wasm) or `locateFile`. */
export interface FalconWasmOptions {
  wasmBinary?: Uint8Array | ArrayBuffer;
  locateFile?: (path: string, prefix: string) => string;
}

let wasm: Promise<FalconWasm> | undefined;
export function loadFalcon(opts: FalconWasmOptions = {}): Promise<FalconWasm> {
  wasm ??= (createFalconModule(opts) as Promise<{ falcon: FalconWasm }>).then((m) => m.falcon);
  return wasm;
}

const seed = (n = 256) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** Compressed Falcon signatures are variable length (~648-662 B); the onchain verifier wants exactly 666, zero padded. */
export function padSignature(sig: Uint8Array): Uint8Array {
  if (sig.length > FALCON_SIG_LEN || sig[0] !== FALCON_SIG_HEADER) throw new Error(`unexpected Falcon signature (len ${sig.length}, header ${sig[0]})`);
  const out = new Uint8Array(FALCON_SIG_LEN);
  out.set(sig);
  return out;
}

export class FalconKeypair implements FalconSigner {
  private constructor(readonly publicKey: Uint8Array, private readonly secretKey: Uint8Array, private readonly f: FalconWasm) {
    if (publicKey.length !== FALCON_PUBKEY_LEN) throw new Error("Falcon-512 public key must be 897 bytes");
  }
  static async generate(opts?: FalconWasmOptions): Promise<FalconKeypair> {
    const f = await loadFalcon(opts);
    const kp = f.keypair(seed());
    return new FalconKeypair(Uint8Array.from(kp.publicKey), Uint8Array.from(kp.privateKey), f);
  }
  static async fromSecretKey(secretKey: Uint8Array, publicKey: Uint8Array, opts?: FalconWasmOptions): Promise<FalconKeypair> {
    const kp = new FalconKeypair(publicKey, secretKey, await loadFalcon(opts));
    // Check the pair actually matches before anyone relies on it.
    const probe = new Uint8Array(32);
    if (!kp.verify(probe, await kp.sign(probe))) throw new Error("Falcon secret key does not match public key");
    return kp;
  }
  /** sha256 of the raw 897-byte key, as stored onchain in Vault.falcon_pubkey_hash. */
  get publicKeyHash(): Uint8Array { return sha256(this.publicKey); }
  async sign(message: Uint8Array): Promise<Uint8Array> {
    return padSignature(this.f.sign(message, this.secretKey, seed()));
  }
  /** Local check (falcon512-js). Onchain verification is what counts. */
  verify(message: Uint8Array, signature: Uint8Array): boolean {
    // Strip the zero padding; a real signature may itself end in 0x00, so retry with zeros restored.
    let end = signature.length;
    while (end > 0 && signature[end - 1] === 0) end--;
    for (let n = end; n <= signature.length; n++) {
      try { if (this.f.verify(message, signature.slice(0, n), this.publicKey)) return true; } catch { /* malformed at this length */ }
    }
    return false;
  }
  /** Raw secret key bytes. Only for encryptFalconKey; never log or persist unencrypted. */
  exportSecretKey(): Uint8Array { return Uint8Array.from(this.secretKey); }
}

/** A signer that returns junk: used only to demonstrate "try without Falcon" being rejected onchain. */
export class NoFalconSigner implements FalconSigner {
  constructor(readonly publicKey: Uint8Array = new Uint8Array(FALCON_PUBKEY_LEN)) {}
  async sign(): Promise<Uint8Array> {
    const s = new Uint8Array(FALCON_SIG_LEN);
    s[0] = FALCON_SIG_HEADER;
    return s;
  }
}
