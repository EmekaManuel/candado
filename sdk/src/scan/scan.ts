/**
 * scan(address): which authorities does a program, mint or wallet depend on, and how
 * quantum-exposed is each? Read-only; works against mainnet or devnet through a ScanSource.
 */
import { PublicKey } from "@solana/web3.js";
import { accountDiscriminator, enc, toBase58, toHex } from "../bytes.js";
import { BPF_LOADER_UPGRADEABLE, PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "../constants.js";
import { vaultSignerAddress } from "../pda.js";
import { assess, score, STATUS, type Role, type Status } from "./assess.js";
import {
  BPF_LOADER_1, BPF_LOADER_2, decodeLoaderV4, decodeMint, decodeProgramData, decodeUpgradeableProgram,
  isMintAccount, isTokenAccount, LOADER_V4, SQUADS_V4_PROGRAM_ID,
} from "./layouts.js";
import { type Controller, DEFAULT_RESOLVE_LIMITS, type ResolveLimits, resolveController } from "./resolve.js";
import type { Cluster, ScanSource } from "./source.js";

export type TargetKind = "program" | "mint" | "wallet";

export interface AuthorityItem {
  /** e.g. "upgrade authority", "mint authority", "permanent delegate" */
  role: string;
  /** What whoever holds it can do. */
  can: string;
  critical: boolean;
  asset: string;
  assetKind: "program" | "mint";
  authority: string | null;
  controller: Controller;
  status: Status;
  label: string;
  icon: string;
  points: number;
  reasons: string[];
  next: string;
}

export interface ScanReport {
  address: string;
  cluster: Cluster;
  kind: TargetKind;
  /** e.g. "Upgradeable program", "Token-2022 mint", "Wallet (Ed25519 key)" */
  title: string;
  /** 0-100, or null when the target controls nothing (a wallet with no authorities). */
  score: number | null;
  summary: string;
  items: AuthorityItem[];
  notes: string[];
  /** RPC features that were unavailable, so results may be incomplete. */
  limits: string[];
  details: Record<string, string | number | boolean | string[]>;
}

export interface ScanOptions {
  resolve?: ResolveLimits;
  maxWalletAssets?: number;
  /** Candidate vault addresses still checked against the live account and signer PDA. */
  knownVaults?: string[];
}

const T = TOKEN_PROGRAM_ID.toBase58(), T22 = TOKEN_2022_PROGRAM_ID.toBase58(), LOADER = BPF_LOADER_UPGRADEABLE.toBase58();
const VAULT_DISC = toHex(accountDiscriminator("Vault"));
const SQUADS_MULTISIG_DISC = toHex(accountDiscriminator("Multisig"));

export const ADDRESS_EXPOSURE_NOTE =
  "Every Solana address is an Ed25519 public key, and it is public from the first transaction. A future quantum computer able to break Ed25519 could derive the private key. Solana's native recovery-key program (planned) protects user accounts; Candado adds a quantum-safe second lock for the authorities a key controls.";

export function isValidAddress(s: string): boolean {
  try { return new PublicKey(s).toBase58() === s; } catch { return false; }
}

export async function scan(src: ScanSource, address: string, opts: ScanOptions = {}): Promise<ScanReport> {
  if (!isValidAddress(address)) throw new Error(`not a valid Solana address: ${address}`);
  const ctx = new Ctx(src, opts.resolve ?? DEFAULT_RESOLVE_LIMITS, opts.knownVaults ?? []);
  const head = await src.getAccount(address, { offset: 0, length: 0 });

  if (head && (head.owner === T || head.owner === T22)) {
    const acc = await src.getAccount(address);
    if (acc && isMintAccount(acc.owner, acc.data, T, T22)) return scanMint(ctx, address, acc.owner === T22, acc.data);
    if (acc && isTokenAccount(acc.owner, acc.data, T, T22)) {
      const mint = new PublicKey(acc.data.subarray(0, 32)).toBase58();
      const r = await scan(src, mint, opts);
      r.notes.unshift(`${address} is a token account; showing its mint ${mint}.`);
      return r;
    }
  }
  if (head && head.owner === LOADER && head.executable) return scanUpgradeable(ctx, address);
  if (head && head.owner === LOADER_V4) return scanLoaderV4(ctx, address);
  if (head && (head.owner === BPF_LOADER_2 || head.owner === BPF_LOADER_1)) {
    const item = await ctx.item("upgrade authority", "can deploy new code to the program", true, address, "program", "upgrade", null);
    return report(src, address, "program", "Program (non-upgradeable loader)", [item], [], [], { loader: head.owner });
  }
  if (head && head.owner === LOADER && !head.executable) {
    throw new Error(`${address} is a loader data account (ProgramData or buffer), not a program: scan the program ID instead`);
  }
  // Candado vault / Squads multisig accounts: their authorities live at the signer / vault PDA.
  if (head && (head.owner === PROGRAM_ID.toBase58() || head.owner === SQUADS_V4_PROGRAM_ID)) {
    const acc = await src.getAccount(address, { offset: 0, length: 8 });
    const disc = acc ? toHex(acc.data) : "";
    if (head.owner === PROGRAM_ID.toBase58() && disc === VAULT_DISC) {
      const signer = vaultSignerAddress(new PublicKey(address)).toBase58();
      const r = await scan(src, signer, opts);
      r.notes.unshift(`${address} is a Candado vault account; authorities are held by its signer ${signer}.`);
      return r;
    }
    if (head.owner === SQUADS_V4_PROGRAM_ID && disc === SQUADS_MULTISIG_DISC) {
      const vault0 = PublicKey.findProgramAddressSync(
        [enc.encode("multisig"), new PublicKey(address).toBytes(), enc.encode("vault"), new Uint8Array([0])], new PublicKey(SQUADS_V4_PROGRAM_ID),
      )[0].toBase58();
      const r = await scan(src, vault0, opts);
      r.notes.unshift(`${address} is a Squads v4 multisig account; showing its vault #0 ${vault0}.`);
      return r;
    }
  }
  const r = await scanWallet(ctx, address, opts.maxWalletAssets ?? 25);
  if (!head) r.notes.unshift(`No account exists at this address on ${src.cluster}${src.cluster === "devnet" ? " (mainnet addresses need a mainnet scan)" : ""}.`);
  return r;
}

class Ctx {
  private cache = new Map<string, Promise<Controller>>();
  constructor(readonly src: ScanSource, readonly limits: ResolveLimits, readonly knownVaults: string[]) {}
  controller(authority: string | null, hints: string[]): Promise<Controller> {
    const k = authority ?? "";
    if (!this.cache.has(k)) this.cache.set(k, resolveController(this.src, authority, hints, this.limits, this.knownVaults));
    return this.cache.get(k)!;
  }
  async item(role: string, can: string, critical: boolean, asset: string, assetKind: "program" | "mint", r: Role, authority: string | null, hints: string[] = []): Promise<AuthorityItem> {
    const controller = await this.controller(authority, hints);
    return { role, can, critical, asset, assetKind, authority, controller, ...assess(controller, r, assetKind, role) };
  }
}

async function scanUpgradeable(ctx: Ctx, program: string): Promise<ScanReport> {
  const acc = await ctx.src.getAccount(program, { offset: 0, length: 36 });
  const pd = acc ? decodeUpgradeableProgram(acc.data) : null;
  if (!pd) throw new Error(`${program}: upgradeable program account without a ProgramData address`);
  const pdAcc = await ctx.src.getAccount(pd, { offset: 0, length: 45 });
  if (!pdAcc) throw new Error(`${program}: ProgramData ${pd} not found (closed program?)`);
  const { authority, slot } = decodeProgramData(pdAcc.data);
  const item = await ctx.item("upgrade authority", "can replace the program's code", true, program, "program", "upgrade", authority, [pd]);
  return report(ctx.src, program, "program", "Upgradeable program", [item], [], [], { programData: pd, lastDeploySlot: Number(slot) });
}

async function scanLoaderV4(ctx: Ctx, program: string): Promise<ScanReport> {
  const acc = await ctx.src.getAccount(program, { offset: 0, length: 48 });
  const { authority, status } = decodeLoaderV4(acc!.data);
  const item = await ctx.item("upgrade authority", "can replace the program's code", true, program, "program", "upgrade", authority);
  return report(ctx.src, program, "program", "Program (loader v4)", [item], [], [], { loaderV4Status: status });
}

async function scanMint(ctx: Ctx, mint: string, token2022: boolean, data: Uint8Array): Promise<ScanReport> {
  const m = decodeMint(data, token2022);
  const items: AuthorityItem[] = [
    await ctx.item("mint authority", "can create new tokens", true, mint, "mint", "mint", m.mintAuthority),
    await ctx.item("freeze authority", "can freeze any holder's token account", false, mint, "mint", "freeze", m.freezeAuthority),
  ];
  for (const e of m.extensionAuthorities) items.push(await ctx.item(e.role, e.can, e.critical, mint, "mint", "extension", e.authority));
  const details: ScanReport["details"] = { supply: m.supply.toString(), decimals: m.decimals };
  if (token2022) details.extensions = m.extensions;
  return report(ctx.src, mint, "mint", token2022 ? "Token-2022 mint" : "SPL Token mint", items, [], [], details);
}

async function scanWallet(ctx: Ctx, wallet: string, max: number): Promise<ScanReport> {
  const self = await ctx.controller(wallet, []);
  const limits: string[] = [], notes: string[] = [];
  const gpa = async (what: string, program: string, filters: Parameters<ScanSource["getProgramAccounts"]>[1], slice?: { offset: number; length: number }) => {
    try { return await ctx.src.getProgramAccounts(program, filters, slice); } catch {
      const msg = `This RPC doesn't allow listing ${what}; results may be incomplete.`;
      if (!limits.includes(msg)) limits.push(msg);
      return [];
    }
  };
  // Upgradeable programs: ProgramData (tag 3) whose authority (offset 13) is the wallet.
  const pds = (await gpa("programs by upgrade authority", LOADER,
    [{ memcmp: { offset: 0, bytes: toBase58(new Uint8Array([3, 0, 0, 0])) } }, { memcmp: { offset: 13, bytes: wallet } }], { offset: 0, length: 0 }))
    .map((x) => x.pubkey).sort();
  const programs: string[] = [];
  for (const pd of pds.slice(0, max)) {
    const p = await gpa("programs by ProgramData", LOADER, [{ dataSize: 36 }, { memcmp: { offset: 4, bytes: pd } }], { offset: 0, length: 0 });
    if (p[0]) programs.push(p[0].pubkey);
  }
  if (pds.length > max) notes.push(`Showing ${max} of ${pds.length} programs.`);
  // Mints where the wallet is mint (offset 4) or freeze (offset 50) authority.
  const T22_MINT = { memcmp: { offset: 165, bytes: toBase58(new Uint8Array([1])) } };
  const queries: [string, string, Parameters<ScanSource["getProgramAccounts"]>[1]][] = [];
  for (const [prog, label] of [[T, "SPL Token"], [T22, "Token-2022"]] as const) {
    for (const off of [4, 50]) {
      queries.push([`${label} mints by authority`, prog, [{ dataSize: 82 }, { memcmp: { offset: off, bytes: wallet } }]]);
      if (prog === T22) queries.push([`${label} mints by authority`, prog, [T22_MINT, { memcmp: { offset: off, bytes: wallet } }]]);
    }
  }
  const mintData = new Map<string, Uint8Array>();
  for (const [what, prog, filters] of queries) {
    for (const r of await gpa(what, prog, filters, { offset: 0, length: 82 })) mintData.set(r.pubkey, r.data);
  }
  const items: AuthorityItem[] = [];
  for (const p of programs) items.push(await ctx.item("upgrade authority", "can replace the program's code", true, p, "program", "upgrade", wallet));
  const mints = [...mintData.keys()].sort();
  for (const mint of mints.slice(0, max)) {
    const m = decodeMint(mintData.get(mint)!, false); // base fields only; extensions aren't searched in wallet mode
    if (m.mintAuthority === wallet) items.push(await ctx.item("mint authority", "can create new tokens", true, mint, "mint", "mint", wallet));
    if (m.freezeAuthority === wallet) items.push(await ctx.item("freeze authority", "can freeze any holder's token account", false, mint, "mint", "freeze", wallet));
  }
  if (mints.length > max) notes.push(`Showing ${max} of ${mints.length} mints.`);
  if (self.kind === "ed25519") notes.push(ADDRESS_EXPOSURE_NOTE);
  if (!items.length) notes.push("No program upgrade authority or mint/freeze authority held by this address was found.");
  notes.push("Wallet scans list upgradeable programs and mint/freeze authorities; Token-2022 extension authorities are only shown when you scan the mint itself.");
  const title = self.kind === "ed25519" ? "Wallet (Ed25519 key)" : self.kind === "candado" ? "Candado vault signer"
    : self.kind === "squads-v4" ? "Squads v4 vault" : "Program-derived address";
  return report(ctx.src, wallet, "wallet", title, items, notes, limits, { controller: self.kind, programs: programs.length, mints: mints.length });
}

function report(src: ScanSource, address: string, kind: TargetKind, title: string, items: AuthorityItem[], notes: string[], limits: string[], details: ScanReport["details"]): ScanReport {
  const s = score(items);
  return { address, cluster: src.cluster, kind, title, score: s, summary: summarize(kind, items, s), items, notes, limits, details };
}

function summarize(kind: TargetKind, items: AuthorityItem[], s: number | null): string {
  if (!items.length) return kind === "wallet" ? "Controls no program or mint authorities." : "No authorities found.";
  const counts = new Map<Status, number>();
  for (const it of items) counts.set(it.status, (counts.get(it.status) ?? 0) + 1);
  const order: Status[] = ["quantum-exposed", "partly-exposed", "unknown", "quantum-locked", "immutable"];
  const parts = order.filter((st) => counts.get(st)).map((st) => `${counts.get(st)} ${STATUS[st].label.toLowerCase()}`);
  const worst = items.filter((i) => i.critical).sort((a, b) => a.points - b.points)[0];
  const lead = worst ? ` The ${worst.role}${kind === "wallet" ? ` of ${worst.asset}` : ""} is ${worst.label.toLowerCase()}.` : "";
  return `Readiness ${s}/100 across ${items.length} authorit${items.length === 1 ? "y" : "ies"}: ${parts.join(", ")}.${lead}`;
}
