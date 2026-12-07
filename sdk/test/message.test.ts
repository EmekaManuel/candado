import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Action, argsHash, buildMessage, DOMAIN_TAG, fromHex, MESSAGE_LEN, toHex } from "../src/index.js";

// Generated independently (Python) and asserted by the Rust unit test in message.rs.
const V = JSON.parse(readFileSync(new URL("../../docs/message-vectors.json", import.meta.url), "utf8"));

describe("message format v1", () => {
  it("domain tag is Candado_V1 + 2 NULs, total 157 bytes", () => {
    expect(new TextDecoder().decode(DOMAIN_TAG)).toBe("Candado_V1\0\0");
    expect(MESSAGE_LEN).toBe(157);
  });

  for (const v of V.vectors) {
    it(`matches Rust vector "${v.name}" byte for byte`, () => {
      const ah = argsHash(fromHex(v.args_hex), v.account_keys_hex.map(fromHex));
      expect(toHex(ah)).toBe(v.args_hash_hex);
      const m = buildMessage({
        genesisHash: fromHex(V.genesis_hash_hex), programId: fromHex(V.program_id_hex), vault: fromHex(V.vault_hex),
        action: v.action as Action, nonce: BigInt(v.nonce), expirySlot: BigInt(v.expiry_slot), argsHash: ah,
      });
      expect(toHex(m)).toBe(v.message_hex); // full-string compare: any single differing byte fails
    });
  }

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
});
