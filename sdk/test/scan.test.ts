import { Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accountDiscriminator, concat, enc, PROGRAM_ID, vaultSignerAddress } from "../src/index.js";
import {
  ADDRESS_EXPOSURE_NOTE, assess, decodeLoaderV4, decodeMint, decodeSquadsMultisig, FIXTURE_RESOLVE_LIMITS, fixtureSource,
  resolveController, scan, score, SQUADS_V4_PROGRAM_ID, type Controller, type Fixture, type ScanReport, type ScanSource,
} from "../src/scan/index.js";

const load = (n: string) => fixtureSource(JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url), "utf8")) as Fixture);
const run = (src: ScanSource, a: string) => scan(src, a, { resolve: FIXTURE_RESOLVE_LIMITS });
const only = (r: ScanReport) => { expect(r.items).toHaveLength(1); return r.items[0]!; };

// ------------------------------------------------------------------ recorded mainnet programs
describe("scanner on recorded mainnet programs", () => {
  const src = load("mainnet-programs");

  it("single Ed25519 upgrade key -> Quantum-exposed, score 0", async () => {
    const r = await run(src, "So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo");
    const it0 = only(r);
    expect(r.kind).toBe("program");
    expect(it0.controller).toEqual({ kind: "ed25519", key: "RY93CZYe5g6drtG7W9PmHRPzaBLZ1uwihTzayQTmJfh" });
    expect(it0.label).toBe("Quantum-exposed");
    expect(it0.next).toMatch(/candado lock program/);
    expect(r.score).toBe(0);
  });

  it("Squads v4 vault -> Partly exposed, multisig decoded with members", async () => {
    for (const [prog, ms, threshold, voters, members, timeLock] of [
      ["dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH", "7qipzLR9j1JcvdxE1XJEFgvoyFmgBpgw5hMdHBMPcJtM", 4, 5, 6, 3600],
      ["whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", "BQsDWkL417U4tVE2sDnPks469pKdm6YzFgKH77doiEjF", 5, 9, 13, 86400],
    ] as const) {
      const r = await run(src, prog);
      const it0 = only(r);
      const c = it0.controller as Extract<Controller, { kind: "squads-v4" }>;
      expect(c.kind).toBe("squads-v4");
      expect(c.multisig).toBe(ms);
      expect(c.vaultIndex).toBe(0);
      expect(c.threshold).toBe(threshold);
      expect(c.members.filter((m) => m.permissions.includes("vote"))).toHaveLength(voters);
      expect(c.members).toHaveLength(members);
      expect(c.members.every((m) => m.ed25519)).toBe(true);
      expect(c.timeLockSecs).toBe(timeLock);
      expect(c.configAuthority).toBeNull();
      expect(it0.label).toBe("Partly exposed");
      expect(r.score).toBe(50);
    }
  });

  it("upgradeable program with no authority -> Immutable", async () => {
    const r = await run(src, "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
    expect(only(r).controller.kind).toBe("none");
    expect(only(r).label).toBe("Immutable");
    expect(r.score).toBe(100);
  });

  it("non-upgradeable loader -> Immutable", async () => {
    const r = await run(src, "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
    expect(r.title).toMatch(/non-upgradeable/);
    expect(only(r).label).toBe("Immutable");
  });

  it("PDA of an undecoded program -> Unknown, names the programs seen, no guess", async () => {
    const r = await run(src, "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");
    const it0 = only(r);
    expect(it0.controller.kind).toBe("pda");
    expect((it0.controller as Extract<Controller, { kind: "pda" }>).programsSeen).toContain("SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu");
    expect(it0.label).toBe("Unknown");
    expect(it0.reasons.join(" ")).toMatch(/Squads v3/);
    expect(it0.reasons.join(" ")).not.toMatch(/likely/);
    expect(r.score).toBe(25);
  });
});

// --------------------------------------------------------------------- recorded mainnet mints
describe("scanner on recorded mainnet mints", () => {
  const src = load("mainnet-mints");

  it("SPL mint with single-key mint and freeze authorities", async () => {
    const r = await run(src, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
    expect(r.title).toBe("SPL Token mint");
    expect(r.items.map((i) => [i.role, i.authority, i.label])).toEqual([
      ["mint authority", "BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG", "Quantum-exposed"],
      ["freeze authority", "7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar", "Quantum-exposed"],
    ]);
    expect(r.score).toBe(0);
  });

  it("SPL mint with both authorities revoked -> Immutable, 100", async () => {
    const r = await run(src, "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
    expect(r.items.map((i) => i.label)).toEqual(["Immutable", "Immutable"]);
    expect(r.items[0]!.reasons[0]).toMatch(/supply is fixed/);
    expect(r.score).toBe(100);
  });

  it("Token-2022 mint: every extension authority decoded (matches `spl-token display`)", async () => {
    const r = await run(src, "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo");
    expect(r.title).toBe("Token-2022 mint");
    const k = "2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk";
    expect(r.items.map((i) => [i.role, i.authority])).toEqual([
      ["mint authority", "DRXA1H9SjZPyPCEeuAWpfwk8GqVW6dZsKFAtdfpFwApX"],
      ["freeze authority", k],
      ["close authority", k],
      ["permanent delegate", k],
      ["transfer fee config authority", k],
      ["withdraw withheld authority", k],
      ["confidential transfer authority", k],
      ["confidential transfer fee authority", k],
      ["transfer hook authority", k],
      ["metadata pointer authority", k],
      ["metadata update authority", k],
    ]);
    expect(r.items.find((i) => i.role === "permanent delegate")!.critical).toBe(true);
    expect(r.items.find((i) => i.role === "metadata update authority")!.next).toMatch(/extension authorities aren't supported yet/);
    expect(r.details.extensions).toEqual(expect.arrayContaining(["PermanentDelegate", "TransferHook", "TokenMetadata"]));
  });
});

// ------------------------------------------------------------------------- recorded devnet
describe("scanner on recorded devnet (Candado)", () => {
  const src = load("devnet");
  const VAULT = "52ipHxvaSJ5AuRFbCt7D9RaqyUxFcceNmuAEhxQ2BNsM", SIGNER = "7dqPYVEhx9tugfR4GBnmrNH49n7nvnEvaiVu6bcq5EYv";

  it("program locked in a Candado vault -> Quantum-locked, vault decoded", async () => {
    const r = await run(src, "JAU2MU1R9ZkxCYYaH4YEP1SYUi51Y4g1xNjK2uU18aAT");
    const c = only(r).controller as Extract<Controller, { kind: "candado" }>;
    expect(c).toMatchObject({ kind: "candado", key: SIGNER, vault: VAULT, active: true, demo: true, recoveryDelaySecs: 60, pendingRecovery: null });
    expect(SIGNER).toBe(vaultSignerAddress(new PublicKey(VAULT)).toBase58());
    expect(only(r).label).toBe("Quantum-locked");
    expect(r.score).toBe(100);
  });

  it("same beacon program before locking (single key) -> Quantum-exposed", async () => {
    const r = await run(src, "B9kBRym3zWV9uSyUjiYA8jtJMkRD3TqJR4LdqWTEvimD");
    expect(only(r).label).toBe("Quantum-exposed");
  });

  it("mint locked in Candado, freeze revoked -> 100", async () => {
    const r = await run(src, "EL5NeNVu5LE6EB2AvkRi1HNuoznSnKG2dw39kDbo4i36");
    expect(r.items.map((i) => i.label)).toEqual(["Quantum-locked", "Immutable"]);
    expect(r.score).toBe(100);
  });

  it("a vault account redirects to its signer and lists what it holds", async () => {
    const r = await run(src, VAULT);
    expect(r.address).toBe(SIGNER);
    expect(r.title).toBe("Candado vault signer");
    expect(r.notes[0]).toMatch(/Candado vault account/);
    expect(only(r).asset).toBe("JAU2MU1R9ZkxCYYaH4YEP1SYUi51Y4g1xNjK2uU18aAT");
    expect(r.limits.join(" ")).toMatch(/doesn't allow listing SPL Token mints/);
  });

  it("wallet: finds the programs it can upgrade, explains address exposure", async () => {
    const r = await run(src, "33aSFTmineckiDsvEohxc78dkZm9xZBQogHjyF1y689y");
    expect(r.kind).toBe("wallet");
    expect(r.title).toBe("Wallet (Ed25519 key)");
    expect(r.items.map((i) => i.asset).sort()).toEqual(["B9kBRym3zWV9uSyUjiYA8jtJMkRD3TqJR4LdqWTEvimD", PROGRAM_ID.toBase58()].sort());
    expect(r.items.every((i) => i.label === "Quantum-exposed")).toBe(true);
    expect(r.notes).toContain(ADDRESS_EXPOSURE_NOTE);
    expect(r.score).toBe(0);
  });

  it("replay is strict: an unrecorded call fails instead of inventing data", async () => {
    await expect(src.getAccount("11111111111111111111111111111111")).rejects.toThrow(/fixture has no answer/);
  });
});

// ------------------------------------------------------------------------ synthetic edge cases
const pk = () => Keypair.generate().publicKey;
function multisigData(o: { config?: PublicKey; threshold: number; timeLock?: number; members: [PublicKey, number][]; rent?: PublicKey }) {
  const u16 = new Uint8Array(2), u32 = new Uint8Array(4), u64 = new Uint8Array(8), n = new Uint8Array(4);
  new DataView(u16.buffer).setUint16(0, o.threshold, true);
  new DataView(u32.buffer).setUint32(0, o.timeLock ?? 0, true);
  new DataView(n.buffer).setUint32(0, o.members.length, true);
  return concat(
    accountDiscriminator("Multisig"), pk().toBytes(), o.config ? o.config.toBytes() : new Uint8Array(32), u16, u32, u64, u64,
    o.rent ? concat(new Uint8Array([1]), o.rent.toBytes()) : new Uint8Array([0]), new Uint8Array([255]), n,
    ...o.members.map(([k, m]) => concat(k.toBytes(), new Uint8Array([m]))),
  );
}
const squads = (m: ReturnType<typeof decodeSquadsMultisig>): Controller => ({
  kind: "squads-v4", key: "x", multisig: "y", vaultIndex: 0, threshold: m.threshold, timeLockSecs: m.timeLockSecs,
  configAuthority: m.configAuthority, members: m.members.map((x) => ({ ...x, ed25519: true })),
});

describe("classifier edge cases", () => {
  it("Squads decoder handles Some(rent_collector) and permission masks", () => {
    const a = pk(), b = pk();
    const m = decodeSquadsMultisig(multisigData({ threshold: 2, members: [[a, 7], [b, 2]], rent: pk(), timeLock: 60 }));
    expect(m.members).toEqual([{ key: a.toBase58(), permissions: ["initiate", "vote", "execute"] }, { key: b.toBase58(), permissions: ["vote"] }]);
    expect(m.configAuthority).toBeNull();
    expect(m.timeLockSecs).toBe(60);
  });

  it("controlled multisig (Ed25519 config authority) -> Quantum-exposed", () => {
    const m = decodeSquadsMultisig(multisigData({ config: pk(), threshold: 3, members: [[pk(), 7], [pk(), 7], [pk(), 7]] }));
    const a = assess(squads(m), "upgrade", "program", "upgrade authority");
    expect(a.status).toBe("quantum-exposed");
    expect(a.reasons.join(" ")).toMatch(/change members and threshold on its own/);
  });

  it("1-of-N multisig -> Quantum-exposed", () => {
    const m = decodeSquadsMultisig(multisigData({ threshold: 1, members: [[pk(), 7], [pk(), 7]] }));
    expect(assess(squads(m), "mint", "mint", "mint authority").status).toBe("quantum-exposed");
  });

  it("pending recovery stays locked but tells the owner to cancel", () => {
    const c: Controller = { kind: "candado", key: "s", vault: "v", owner: "o", active: true, demo: false, recoveryDelaySecs: 86400, pendingRecovery: { newOwner: "n", etaUnix: 2_000_000_000 } };
    const a = assess(c, "upgrade", "program", "upgrade authority");
    expect(a.status).toBe("quantum-locked");
    expect(a.next).toMatch(/candado recover cancel/);
    expect(a.reasons.join(" ")).toMatch(/1 day public delay/);
  });

  it("inactive Candado vault is not counted as locked", () => {
    const c: Controller = { kind: "candado", key: "s", vault: "v", owner: "o", active: false, demo: false, recoveryDelaySecs: 3600, pendingRecovery: null };
    expect(assess(c, "upgrade", "program", "upgrade authority").status).toBe("unknown");
  });

  it("loader v4: Finalized -> no authority; Deployed -> authority", () => {
    const k = pk(), d = new Uint8Array(48);
    d.set(k.toBytes(), 8);
    d[40] = 1;
    expect(decodeLoaderV4(d)).toEqual({ authority: k.toBase58(), status: "Deployed" });
    d[40] = 2;
    expect(decodeLoaderV4(d)).toEqual({ authority: null, status: "Finalized" });
  });

  it("Token-2022 TLV: zero authority = none, unknown extension types are named, padding stops the walk", () => {
    const base = new Uint8Array(166);
    base[165] = 1; // AccountType::Mint
    const tlv = (type: number, value: Uint8Array) => { const h = new Uint8Array(4); new DataView(h.buffer).setUint16(0, type, true); new DataView(h.buffer).setUint16(2, value.length, true); return concat(h, value); };
    const del = pk();
    const data = concat(base, tlv(12, del.toBytes()), tlv(3, new Uint8Array(32)), tlv(99, new Uint8Array(5)), new Uint8Array(8));
    const m = decodeMint(data, true);
    expect(m.extensions).toEqual(["PermanentDelegate", "MintCloseAuthority", "Extension#99"]);
    expect(m.extensionAuthorities).toEqual([
      expect.objectContaining({ role: "permanent delegate", authority: del.toBase58(), critical: true }),
      expect.objectContaining({ role: "close authority", authority: null }),
    ]);
  });

  it("score: weighted mean, critical authorities count 3x", () => {
    expect(score([{ status: "quantum-exposed", critical: true }, { status: "immutable", critical: false }])).toBe(25);
    expect(score([])).toBeNull();
  });

  it("resolver never reports Candado/Squads without decoding the account", async () => {
    // A transaction mentions a key whose derived signer matches, but the account isn't a Candado vault.
    const vault = pk(), signer = vaultSignerAddress(vault).toBase58();
    const src: ScanSource = {
      cluster: "devnet",
      getAccount: async () => ({ owner: SQUADS_V4_PROGRAM_ID, executable: false, lamports: 1, data: enc.encode("not a vault") }),
      getSignatures: async () => ["sig"],
      getTransactionKeys: async () => ({ keys: [vault.toBase58()], programs: [PROGRAM_ID.toBase58()] }),
      getProgramAccounts: async () => [],
    };
    const c = await resolveController(src, signer, [], FIXTURE_RESOLVE_LIMITS);
    expect(c.kind).toBe("pda");
  });
});
