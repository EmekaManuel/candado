import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import {
  Action, argsHash, COMPUTE_UNITS, createVaultIx, decodeVault, falconInstruction, ixDiscriminator, NoFalconSigner,
  programDataAddress, toHex, transferSolSpec, upgradeProgramSpec, vaultAddress, vaultSignerAddress,
} from "../src/index.js";

const owner = Keypair.generate().publicKey;
const vault = vaultAddress(owner, 1);

describe("instruction builders", () => {
  it("upgrade_program: data = disc | nonce | expiry | 666-byte sig; spill defaults to owner", async () => {
    const program = Keypair.generate().publicKey, buffer = Keypair.generate().publicKey;
    const spec = upgradeProgramSpec({ owner, vault, program, buffer });
    expect(spec.hashedKeys.map((k) => k.toBase58())).toEqual(
      [owner, vault, vaultSignerAddress(vault), program, programDataAddress(program), buffer, owner].map((k) => k.toBase58()));
    const ixs = await falconInstruction(spec, { signer: new NoFalconSigner(), nonce: 7n, expirySlot: 99n });
    expect(ixs).toHaveLength(2); // compute budget + upgrade
    const data = ixs[1]!.data;
    expect(data.length).toBe(8 + 8 + 8 + 666);
    expect(toHex(data.subarray(0, 8))).toBe(toHex(ixDiscriminator("upgrade_program")));
    expect(data.readBigUInt64LE(8)).toBe(7n);
    expect(data.readBigUInt64LE(16)).toBe(99n);
  });

  it("create_vault has no compute-budget ix (size) and encodes demo last", () => {
    const ixs = createVaultIx({ owner, vault, vaultId: 1, falconPublicKey: new Uint8Array(897), recoveryDelaySecs: 60, demo: true });
    expect(ixs).toHaveLength(1);
    expect(COMPUTE_UNITS.create_vault).toBeNull();
    expect(ixs[0]!.data.at(-1)).toBe(1);
  });

  it("transfer_sol hashes [owner, vault, vault_signer, to] and amount LE", () => {
    const to = Keypair.generate().publicKey;
    const s = transferSolSpec({ owner, vault, to, lamports: 5n });
    expect(s.action).toBe(Action.TransferSol);
    expect(toHex(s.args)).toBe("0500000000000000");
    expect(toHex(argsHash(s.args, s.hashedKeys))).toBe(toHex(argsHash(s.args, [owner, vault, vaultSignerAddress(vault), to])));
  });
});

describe("vault decoding", () => {
  const disc = Uint8Array.from(Buffer.from("d308e82b02987577", "hex")); // sha256("account:Vault")[0..8]
  function vaultBytes(pending: boolean) {
    const parts: number[] = [...disc, ...owner.toBytes(), ...new Uint8Array(1024), ...new Uint8Array(32).fill(9), 1];
    const le = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigInt64LE(n); return [...b]; };
    parts.push(...le(3n), ...le(60n));
    if (pending) parts.push(1, ...new PublicKey(new Uint8Array(32).fill(5)).toBytes(), 0, ...le(1234n)); else parts.push(0);
    parts.push(...Buffer.from("demo".padEnd(32, "\0")), ...le(1n), 254, 253, 1);
    return Uint8Array.from(parts);
  }
  it("decodes with and without a pending recovery (fields shift)", () => {
    for (const pending of [false, true]) {
      const v = decodeVault(vault, vaultBytes(pending));
      expect(v.owner.equals(owner)).toBe(true);
      expect(v.status).toBe("Active");
      expect(v.nonce).toBe(3n);
      expect(v.label).toBe("demo");
      expect(v.demo).toBe(true);
      expect(v.signerBump).toBe(253);
      expect(v.pendingRecovery?.etaUnix ?? null).toBe(pending ? 1234n : null);
    }
  });
});
