import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Action, argsHash, buildMessage, decryptFalconKey, encryptFalconKey, FalconKeypair, toHex, u64le } from "../src/index.js";

const fastScrypt = { N: 1 << 10, r: 8, p: 1 }; // tests only
const RUST_SIGNER = new URL("../../program/signer/target/release/falcon-spike-signer", import.meta.url).pathname;

describe("Falcon signer", () => {
  it("rejects each pairwise account swap in an ordered message fixture", async () => {
    const kp = await FalconKeypair.generate();
    const accounts = Array.from({ length: 7 }, (_, i) => new Uint8Array(32).fill(i + 1));
    const message = (keys: Uint8Array[]) => buildMessage({
      vault: accounts[1]!, action: Action.TransferToken, nonce: 6n, expirySlot: 500n,
      argsHash: argsHash(u64le(500), keys),
    });
    const original = message(accounts);
    const signature = await kp.sign(original);
    expect(kp.verify(original, signature)).toBe(true);
    for (let left = 0; left < accounts.length; left++) {
      for (let right = left + 1; right < accounts.length; right++) {
        const swapped = accounts.slice();
        [swapped[left], swapped[right]] = [swapped[right]!, swapped[left]!];
        expect(kp.verify(message(swapped), signature), `accounts ${left} and ${right}`).toBe(false);
      }
    }
  });

  it("produces 666-byte, 0x39-header, zero-padded signatures that verify", async () => {
    const kp = await FalconKeypair.generate();
    expect(kp.publicKey.length).toBe(897);
    for (let i = 0; i < 20; i++) {
      const m = new Uint8Array(157).fill(i);
      const s = await kp.sign(m);
      expect(s.length).toBe(666);
      expect(s[0]).toBe(0x39);
      expect(kp.verify(m, s)).toBe(true);
      const bad = Uint8Array.from(s); bad[100]! ^= 1;
      expect(kp.verify(m, bad)).toBe(false);
    }
  });

  it.runIf(existsSync(RUST_SIGNER))("SDK signatures over SDK messages verify with solana_falcon512 (Rust host)", async () => {
    const kp = await FalconKeypair.generate();
    const lines: string[] = [];
    for (let i = 0; i < 200; i++) {
      const m = buildMessage({ vault: new Uint8Array(32).fill(i), action: Action.Upgrade, nonce: BigInt(i), expirySlot: 1000n, argsHash: new Uint8Array(32).fill(7) });
      const s = await kp.sign(m);
      lines.push(`${toHex(kp.publicKey)} ${toHex(s)} ${toHex(m)} 1`);
      const wrong = Uint8Array.from(m); wrong[120]! ^= 1;
      lines.push(`${toHex(kp.publicKey)} ${toHex(s)} ${toHex(wrong)} 0`);
    }
    const f = join(mkdtempSync(join(tmpdir(), "candado-")), "sigs.txt");
    writeFileSync(f, lines.join("\n"));
    const out = execFileSync(RUST_SIGNER, ["verifyfile", f]).toString();
    expect(out).toContain("mismatches=0");
  });
});

describe("encrypted key file (scrypt + AES-256-GCM)", () => {
  it("round-trips and the decrypted key still signs", async () => {
    const kp = await FalconKeypair.generate();
    const file = encryptFalconKey(kp, "correct horse battery", fastScrypt);
    expect(file.ciphertext).not.toContain(toHex(kp.exportSecretKey()).slice(0, 64));
    const back = await decryptFalconKey(JSON.parse(JSON.stringify(file)), "correct horse battery");
    const m = new Uint8Array([1, 2, 3]);
    expect(kp.verify(m, await back.sign(m))).toBe(true);
  });
  it("rejects a wrong passphrase, tampered ciphertext and a swapped public key", async () => {
    const kp = await FalconKeypair.generate();
    const file = encryptFalconKey(kp, "correct horse battery", fastScrypt);
    await expect(decryptFalconKey(file, "wrong passphrase!")).rejects.toThrow(/wrong passphrase/);
    const t = { ...file, ciphertext: (file.ciphertext[0] === "0" ? "1" : "0") + file.ciphertext.slice(1) };
    await expect(decryptFalconKey(t, "correct horse battery")).rejects.toThrow(/wrong passphrase/);
    const other = await FalconKeypair.generate();
    const swapped = { ...file, publicKey: toHex(other.publicKey), publicKeyHash: toHex(other.publicKeyHash) };
    await expect(decryptFalconKey(swapped, "correct horse battery")).rejects.toThrow();
  });
  it("refuses short passphrases", async () => {
    const kp = await FalconKeypair.generate();
    expect(() => encryptFalconKey(kp, "short", fastScrypt)).toThrow(/at least 8/);
  });
});
