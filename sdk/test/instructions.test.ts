import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import {
  Action, argsHash, COMPUTE_UNITS, createVaultIx, decodeVault, falconInstruction, ixDiscriminator, NoFalconSigner,
  DEVNET_GENESIS_HASH, ERROR_NAMES, LEGACY_TX_LIMIT, keypairWallet, programDataAddress, sendTx, setBufferAuthorityIx,
  messageFor, sha256, toHex, transferSolSpec, upgradeProgramSpec, vaultAddress, vaultSignerAddress,
} from "../src/index.js";

const owner = Keypair.generate().publicKey;
const vault = vaultAddress(owner, 1);

describe("instruction builders", () => {
  it("upgrade_program: data = disc | nonce | expiry | 666-byte sig; spill defaults to owner", async () => {
    const program = Keypair.generate().publicKey, buffer = Keypair.generate().publicKey;
    const spec = upgradeProgramSpec({ owner, vault, program, buffer, bufferHash: sha256(new Uint8Array([1])) });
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

  it("fits the buffer handoff and Falcon upgrade in one legacy transaction", async () => {
    const program = Keypair.generate().publicKey, buffer = Keypair.generate().publicKey;
    const spec = upgradeProgramSpec({ owner, vault, program, buffer, bufferHash: sha256(new Uint8Array([1])) });
    const [budget, upgrade] = await falconInstruction(spec, { signer: new NoFalconSigner(), nonce: 1n, expirySlot: 99n });
    const tx = new Transaction({ feePayer: owner, recentBlockhash: PublicKey.default.toBase58() });
    tx.add(budget!, setBufferAuthorityIx(buffer, owner, vaultSignerAddress(vault)), upgrade!);
    expect(tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length).toBeLessThanOrEqual(LEGACY_TX_LIMIT);
  });

  it("binds the full loader payload digest without adding transaction bytes", () => {
    const program = Keypair.generate().publicKey, buffer = Keypair.generate().publicKey;
    const base = { owner, vault, program, buffer };
    const first = upgradeProgramSpec({ ...base, bufferHash: sha256(Uint8Array.of(1, 0, 0)) });
    const second = upgradeProgramSpec({ ...base, bufferHash: sha256(Uint8Array.of(1, 0, 1)) });
    expect(first.dataArgs).toHaveLength(0);
    expect(first.args).toHaveLength(32);
    expect(messageFor(first, 1, 100)).not.toEqual(messageFor(second, 1, 100));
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

it("preserves the transaction receipt when confirmation rejects with a raw program error", async () => {
  const connection = new Connection("http://localhost:8899");
  const payer = Keypair.generate();
  const signature = "test-signature";
  vi.spyOn(connection, "getGenesisHash").mockResolvedValue(DEVNET_GENESIS_HASH);
  vi.spyOn(connection, "getLatestBlockhash").mockResolvedValue({ blockhash: PublicKey.default.toBase58(), lastValidBlockHeight: 1 });
  vi.spyOn(connection, "sendRawTransaction").mockResolvedValue(signature);
  vi.spyOn(connection, "confirmTransaction").mockRejectedValue({ InstructionError: [0, { Custom: 6000 + ERROR_NAMES.indexOf("BadFalconSignature") }] });
  const read = vi.spyOn(connection, "getTransaction").mockResolvedValue(null);
  const instructions = [SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: owner, lamports: 1 })];
  await expect(sendTx(connection, keypairWallet(payer), instructions, [], { skipPreflight: true })).rejects.toMatchObject({
    errorName: "BadFalconSignature", receipt: { signature, logs: undefined },
  });
  // It kept looking for the failed transaction in history before giving up; no logs = never read back.
  expect(read.mock.calls.length).toBe(7);
}, 15_000);
