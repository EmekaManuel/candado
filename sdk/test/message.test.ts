import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Action, argsHash, buildMessage, concat, DOMAIN_TAG, fromHex, i64le, MESSAGE_LEN, sha256, toHex, u32le, u64le } from "../src/index.js";

// Generated independently (Python) and asserted by the Rust unit test in message.rs.
const V = JSON.parse(readFileSync(new URL("../../docs/message-vectors.json", import.meta.url), "utf8"));

describe("message format v1", () => {
  it("domain tag is Candado_V1 + 2 NULs, total 157 bytes", () => {
    expect(new TextDecoder().decode(DOMAIN_TAG)).toBe("Candado_V1\0\0");
    expect(MESSAGE_LEN).toBe(157);
  });

  for (const v of V.vectors) {
    it(`matches Rust vector "${v.name}" byte for byte`, () => {
      if (v.fixture_payload_hex) expect(toHex(sha256(fromHex(v.fixture_payload_hex)))).toBe(v.args_hex);
      const ah = argsHash(fromHex(v.args_hex), v.account_keys_hex.map(fromHex));
      expect(toHex(ah)).toBe(v.args_hash_hex);
      const m = buildMessage({
        genesisHash: fromHex(V.genesis_hash_hex), programId: fromHex(V.program_id_hex), vault: fromHex(V.vault_hex),
        action: v.action as Action, nonce: BigInt(v.nonce), expirySlot: BigInt(v.expiry_slot), argsHash: ah,
      });
      expect(toHex(m)).toBe(v.message_hex); // full-string compare: any single differing byte fails
    });
  }

  it("matches the Rust digest over 128 generated messages", () => {
    let state = Number.parseInt(V.property_corpus.seed, 16);
    const bytes = (length: number) => Uint8Array.from({ length }, () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return state & 255;
    });
    const u64 = () => new DataView(bytes(8).buffer).getBigUint64(0, true);
    const corpus = Array.from({ length: V.property_corpus.cases }, (_, i) => {
      const genesisHash = bytes(32), programId = bytes(32), vault = bytes(32);
      const args = bytes(i % 35);
      const accounts = Array.from({ length: i % 7 + 1 }, () => bytes(32));
      const nonce = [0n, (1n << 64n) - 1n, u64()][i % 3]!;
      return buildMessage({ genesisHash, programId, vault, action: (i % 11) as Action, nonce, expirySlot: u64(), argsHash: argsHash(args, accounts) });
    });
    expect(toHex(sha256(concat(...corpus)))).toBe(V.property_corpus.sha256);
  });

  it("every field changes the message", () => {
    const base = { genesisHash: new Uint8Array(32).fill(1), programId: new Uint8Array(32).fill(2), vault: new Uint8Array(32).fill(3), action: Action.MintTo, nonce: 5n, expirySlot: 6n, argsHash: new Uint8Array(32).fill(7) };
    const ref = toHex(buildMessage(base));
    const variants = [
      { genesisHash: new Uint8Array(32).fill(9) }, { programId: new Uint8Array(32).fill(9) }, { vault: new Uint8Array(32).fill(9) },
      { action: Action.SetMintAuthority }, { nonce: 9n }, { expirySlot: 9n }, { argsHash: new Uint8Array(32).fill(9) },
    ];
    for (const v of variants) expect(toHex(buildMessage({ ...base, ...v }))).not.toBe(ref);
  });

  it("args hash binds account order", () => {
    const a = new Uint8Array(32).fill(1), b = new Uint8Array(32).fill(2);
    expect(toHex(argsHash(new Uint8Array([1]), [a, b]))).not.toBe(toHex(argsHash(new Uint8Array([1]), [b, a])));
  });

  it("encodes integer boundaries and rejects lossy values before signing", () => {
    expect(toHex(u64le((1n << 64n) - 1n))).toBe("ffffffffffffffff");
    expect(toHex(i64le(-(1n << 63n)))).toBe("0000000000000080");
    expect(toHex(u32le(0xffff_ffff))).toBe("ffffffff");
    for (const encode of [() => u64le(-1n), () => u64le(1n << 64n), () => u64le(Number.MAX_SAFE_INTEGER + 1),
      () => i64le(1n << 63n), () => i64le(-(1n << 63n) - 1n), () => u32le(0x1_0000_0000), () => u32le(1.5)]) {
      expect(encode).toThrow(RangeError);
    }
  });
});
