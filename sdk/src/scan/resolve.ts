/**
 * Who really controls an authority address?
 *  - on the Ed25519 curve           -> a single private key
 *  - a Candado vault signer PDA     -> Ed25519 owner + Falcon-512 (verified by decoding the vault)
 *  - a Squads v4 vault PDA          -> M-of-N multisig (verified by decoding the multisig)
 *  - any other PDA                  -> some program; named from recent transactions when possible
 *
 * A PDA can't be inverted, so candidates come from recent transactions that touch the authority
 * (and the asset): for every account key K in a transaction that invoked Candado or Squads v4 we
 * derive signer(K) / vault(K, i) and compare. A match is only reported after the candidate account
 * is fetched, is owned by the right program and decodes.
 */
import { PublicKey } from "@solana/web3.js";
import { enc } from "../bytes.js";
import { PROGRAM_ID } from "../constants.js";
import { decodeVault } from "../vault.js";
import { vaultSignerAddress } from "../pda.js";
import { decodeSquadsMultisig, SQUADS_V4_PROGRAM_ID, type SquadsMember } from "./layouts.js";
import type { ScanSource } from "./source.js";

export type Controller =
  | { kind: "none" }
  | { kind: "ed25519"; key: string }
  | {
      kind: "candado"; key: string; vault: string; owner: string; active: boolean; demo: boolean;
      recoveryDelaySecs: number; pendingRecovery: { newOwner: string; etaUnix: number } | null;
    }
  | {
      kind: "squads-v4"; key: string; multisig: string; vaultIndex: number; threshold: number; timeLockSecs: number;
      configAuthority: string | null; members: (SquadsMember & { ed25519: boolean })[];
    }
  | { kind: "pda"; key: string; accountOwner: string | null; programsSeen: string[]; historyChecked: number; historyFailed: number };

export interface ResolveLimits {
  signatures: number; hintSignatures: number; transactions: number; squadsVaultIndexes: number; concurrency: number;
  /** Stop reading history after this long (rate-limited public RPCs). Use Infinity when recording/replaying fixtures. */
  historyBudgetMs: number;
}
export const DEFAULT_RESOLVE_LIMITS: ResolveLimits = {
  signatures: 15, hintSignatures: 8, transactions: 15, squadsVaultIndexes: 8, concurrency: 2, historyBudgetMs: 20_000,
};
/** Deterministic limits for recording and replaying fixtures. */
export const FIXTURE_RESOLVE_LIMITS: ResolveLimits = { ...DEFAULT_RESOLVE_LIMITS, historyBudgetMs: Infinity };

export const KNOWN_PROGRAMS: Record<string, string> = {
  [PROGRAM_ID.toBase58()]: "Candado",
  [SQUADS_V4_PROGRAM_ID]: "Squads v4",
  SMPLecH534NA9acpos4G6x7uf3LWbCAwZQE9e8ZekMu: "Squads v3",
  GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw: "SPL Governance",
};
/** Programs that show up in almost every transaction and say nothing about who controls a PDA. */
const NOISE = new Set([
  "11111111111111111111111111111111", "ComputeBudget111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo", "BPFLoaderUpgradeab1e11111111111111111111111",
  "L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95", "AddressLookupTab1e1111111111111111111111111",
]);

export const isOnCurve = (k: string) => PublicKey.isOnCurve(new PublicKey(k).toBytes());

const squadsVault = (multisig: string, index: number) => PublicKey.findProgramAddressSync(
  [enc.encode("multisig"), new PublicKey(multisig).toBytes(), enc.encode("vault"), new Uint8Array([index])],
  new PublicKey(SQUADS_V4_PROGRAM_ID),
)[0].toBase58();

const settle = async <T>(p: Promise<T>, fallback: T): Promise<T> => { try { return await p; } catch { return fallback; } };

export async function resolveController(
  src: ScanSource, authority: string | null, hints: string[] = [], limits: ResolveLimits = DEFAULT_RESOLVE_LIMITS,
  knownVaults: string[] = [],
): Promise<Controller> {
  if (!authority) return { kind: "none" };
  if (isOnCurve(authority)) return { kind: "ed25519", key: authority };

  for (const vault of knownVaults) {
    let key: PublicKey;
    try { key = new PublicKey(vault); } catch { continue; }
    if (vaultSignerAddress(key).toBase58() !== authority) continue;
    const controller = await candadoVault(src, vault, authority);
    if (controller) return controller;
  }

  const head = await settle(src.getAccount(authority, { offset: 0, length: 0 }), null);
  const sigs = [...new Set([
    ...(await settle(src.getSignatures(authority, limits.signatures), [] as string[])),
    ...(await Promise.all(hints.map((h) => settle(src.getSignatures(h, limits.hintSignatures), [] as string[])))).flat(),
  ])].slice(0, limits.transactions);

  const seen = new Map<string, number>();
  const candado = PROGRAM_ID.toBase58();
  let failed = 0, checked = 0;
  const deadline = Date.now() + limits.historyBudgetMs;
  for (let i = 0; i < sigs.length && Date.now() < deadline; i += limits.concurrency) {
    const txs = await Promise.all(sigs.slice(i, i + limits.concurrency).map((s) => settle(src.getTransactionKeys(s), undefined)));
    checked += txs.length;
    for (const tx of txs) {
      if (tx === undefined) failed++;
      if (!tx) continue;
      for (const p of new Set(tx.programs)) seen.set(p, (seen.get(p) ?? 0) + 1);
      if (tx.programs.includes(candado)) {
        for (const k of tx.keys) {
          if (k === authority || vaultSignerAddress(new PublicKey(k)).toBase58() !== authority) continue;
          const c = await candadoVault(src, k, authority);
          if (c) return c;
        }
      }
      if (tx.programs.includes(SQUADS_V4_PROGRAM_ID)) {
        for (const k of tx.keys) {
          if (k === authority || isOnCurve(k)) continue; // multisig accounts are PDAs
          for (let v = 0; v < limits.squadsVaultIndexes; v++) {
            if (squadsVault(k, v) !== authority) continue;
            const c = await squadsController(src, k, v, authority);
            if (c) return c;
          }
        }
      }
    }
  }
  const programsSeen = [...seen.entries()].filter(([p]) => !NOISE.has(p)).sort((a, b) => b[1] - a[1]).map(([p]) => p);
  return { kind: "pda", key: authority, accountOwner: head?.owner ?? null, programsSeen, historyChecked: checked - failed, historyFailed: failed + (sigs.length - checked) };
}

async function candadoVault(src: ScanSource, vault: string, signer: string): Promise<Controller | null> {
  const a = await settle(src.getAccount(vault), null);
  if (!a || a.owner !== PROGRAM_ID.toBase58()) return null;
  try {
    const v = decodeVault(new PublicKey(vault), a.data);
    return {
      kind: "candado", key: signer, vault, owner: v.owner.toBase58(), active: v.status === "Active", demo: v.demo,
      recoveryDelaySecs: Number(v.recoveryDelaySecs),
      pendingRecovery: v.pendingRecovery ? { newOwner: v.pendingRecovery.newOwner.toBase58(), etaUnix: Number(v.pendingRecovery.etaUnix) } : null,
    };
  } catch { return null; }
}

async function squadsController(src: ScanSource, multisig: string, vaultIndex: number, key: string): Promise<Controller | null> {
  const a = await settle(src.getAccount(multisig), null);
  if (!a || a.owner !== SQUADS_V4_PROGRAM_ID) return null;
  try {
    const m = decodeSquadsMultisig(a.data);
    return {
      kind: "squads-v4", key, multisig, vaultIndex, threshold: m.threshold, timeLockSecs: m.timeLockSecs,
      configAuthority: m.configAuthority, members: m.members.map((x) => ({ ...x, ed25519: isOnCurve(x.key) })),
    };
  } catch { return null; }
}
