import { sha256 } from "@noble/hashes/sha2.js";

export const enc = new TextEncoder();
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function boundedInteger(n: bigint | number, min: bigint, max: bigint): bigint {
  if (typeof n === "number" && !Number.isSafeInteger(n)) throw new RangeError("Use bigint for integers outside JavaScript's safe range");
  const value = BigInt(n);
  if (value < min || value > max) throw new RangeError(`Integer must be between ${min} and ${max}`);
  return value;
}
export function u64le(n: bigint | number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, boundedInteger(n, 0n, (1n << 64n) - 1n), true);
  return b;
}
export function i64le(n: bigint | number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigInt64(0, boundedInteger(n, -(1n << 63n), (1n << 63n) - 1n), true);
  return b;
}
export function u32le(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, Number(boundedInteger(n, 0n, 0xffff_ffffn)), true);
  return b;
}
export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export function fromHex(h: string): Uint8Array {
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new Error("bad hex");
  return Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
}
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Base58 of arbitrary bytes (RPC memcmp filters, short byte strings). */
export function toBase58(b: Uint8Array): string {
  let n = BigInt("0x" + (toHex(b) || "0")), s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x === 0) s = "1" + s; else break; }
  return s;
}
/** Anchor instruction discriminator: sha256("global:<name>")[0..8]. */
export const ixDiscriminator = (name: string) => sha256(enc.encode(`global:${name}`)).slice(0, 8);
/** Anchor account discriminator: sha256("account:<Name>")[0..8]. */
export const accountDiscriminator = (name: string) => sha256(enc.encode(`account:${name}`)).slice(0, 8);
export { sha256 };
