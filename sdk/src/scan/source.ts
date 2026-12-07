/**
 * Read-only data source for the scanner. The scanner only ever reads: this interface has no way
 * to send a transaction. `connectionSource` wraps a web3.js Connection; `RecordingSource` records
 * every call so real mainnet/devnet data can be frozen into test fixtures and replayed with
 * `fixtureSource`.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { fromHex, toHex } from "../bytes.js";
import { DEVNET_GENESIS_HASH, MAINNET_GENESIS_HASH } from "../constants.js";

export type Cluster = "mainnet" | "devnet";
export interface RawAccount { owner: string; executable: boolean; lamports: number; data: Uint8Array }
export interface TxKeys { keys: string[]; programs: string[] }
export interface Slice { offset: number; length: number }
export type GpaFilter = { memcmp: { offset: number; bytes: string } } | { dataSize: number };
export interface GpaResult { pubkey: string; data: Uint8Array }

export interface ScanSource {
  readonly cluster: Cluster;
  getAccount(address: string, slice?: Slice): Promise<RawAccount | null>;
  /** Newest first. */
  getSignatures(address: string, limit: number): Promise<string[]>;
  /** Every account key (incl. lookup-table keys) and every program invoked (incl. inner CPIs). */
  getTransactionKeys(signature: string): Promise<TxKeys | null>;
  getProgramAccounts(program: string, filters: GpaFilter[], slice?: Slice): Promise<GpaResult[]>;
}

/** Which cluster an RPC serves, from its genesis hash. */
export async function detectCluster(connection: Connection): Promise<Cluster | "other"> {
  const g = await connection.getGenesisHash();
  return g === MAINNET_GENESIS_HASH ? "mainnet" : g === DEVNET_GENESIS_HASH ? "devnet" : "other";
}

export function connectionSource(connection: Connection, cluster: Cluster): ScanSource {
  return {
    cluster,
    async getAccount(address, slice) {
      const a = await connection.getAccountInfo(new PublicKey(address), { commitment: "confirmed", ...(slice ? { dataSlice: slice } : {}) });
      return a ? { owner: a.owner.toBase58(), executable: a.executable, lamports: a.lamports, data: new Uint8Array(a.data) } : null;
    },
    async getSignatures(address, limit) {
      const s = await connection.getSignaturesForAddress(new PublicKey(address), { limit }, "confirmed");
      return s.map((x) => x.signature);
    },
    async getTransactionKeys(signature) {
      const tx = await connection.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx) return null;
      const msg = tx.transaction.message;
      const keys = msg.getAccountKeys(tx.meta?.loadedAddresses ? { accountKeysFromLookups: tx.meta.loadedAddresses } : undefined)
        .keySegments().flat().map((k) => k.toBase58());
      const idx = new Set<number>(msg.compiledInstructions.map((i) => i.programIdIndex));
      for (const inner of tx.meta?.innerInstructions ?? []) for (const i of inner.instructions) idx.add(i.programIdIndex);
      return { keys, programs: [...idx].map((i) => keys[i]).filter((k): k is string => !!k) };
    },
    async getProgramAccounts(program, filters, slice) {
      const r = await connection.getProgramAccounts(new PublicKey(program), {
        commitment: "confirmed", filters, ...(slice ? { dataSlice: slice } : {}),
      });
      return r.map((x) => ({ pubkey: x.pubkey.toBase58(), data: new Uint8Array(x.account.data) }));
    },
  };
}

// ----------------------------------------------------------------------------- record / replay
type Stored = { owner: string; executable: boolean; lamports: number; data: string } | null | string[] | TxKeys
  | { pubkey: string; data: string }[] | { error: string };
export interface Fixture { cluster: Cluster; recordedAt: string; note?: string; calls: Record<string, Stored> }

const key = (method: string, ...args: unknown[]) => `${method} ${JSON.stringify(args)}`;

/** Wraps a source and records every answer (and every RPC error) for `fixtureSource`. */
export class RecordingSource implements ScanSource {
  readonly calls: Record<string, Stored> = {};
  constructor(private readonly inner: ScanSource) {}
  get cluster() { return this.inner.cluster; }
  private async rec<T>(k: string, f: () => Promise<T>, store: (v: T) => Stored): Promise<T> {
    try {
      const v = await f();
      this.calls[k] = store(v);
      return v;
    } catch (e) {
      this.calls[k] = { error: (e as Error).message ?? String(e) };
      throw e;
    }
  }
  getAccount(address: string, slice?: Slice) {
    return this.rec(key("getAccount", address, slice ?? null), () => this.inner.getAccount(address, slice),
      (a) => (a ? { ...a, data: toHex(a.data) } : null));
  }
  getSignatures(address: string, limit: number) {
    return this.rec(key("getSignatures", address, limit), () => this.inner.getSignatures(address, limit), (s) => s);
  }
  getTransactionKeys(signature: string) {
    return this.rec(key("getTransactionKeys", signature), () => this.inner.getTransactionKeys(signature), (t) => t ?? { keys: [], programs: [] });
  }
  getProgramAccounts(program: string, filters: GpaFilter[], slice?: Slice) {
    return this.rec(key("getProgramAccounts", program, filters, slice ?? null), () => this.inner.getProgramAccounts(program, filters, slice),
      (r) => r.map((x) => ({ pubkey: x.pubkey, data: toHex(x.data) })));
  }
  fixture(note?: string): Fixture {
    return { cluster: this.cluster, recordedAt: new Date().toISOString(), ...(note ? { note } : {}), calls: this.calls };
  }
}

/** Replays a recorded fixture. A call that was not recorded throws, so tests can't silently drift. */
export function fixtureSource(f: Fixture): ScanSource {
  const get = (k: string): Stored => {
    if (!(k in f.calls)) throw new Error(`fixture has no answer for: ${k}`);
    const v = f.calls[k]!;
    if (v && typeof v === "object" && "error" in v) throw new Error(v.error);
    return v;
  };
  return {
    cluster: f.cluster,
    async getAccount(address, slice) {
      const v = get(key("getAccount", address, slice ?? null)) as { owner: string; executable: boolean; lamports: number; data: string } | null;
      return v ? { ...v, data: fromHex(v.data) } : null;
    },
    async getSignatures(address, limit) { return get(key("getSignatures", address, limit)) as string[]; },
    async getTransactionKeys(signature) { return get(key("getTransactionKeys", signature)) as TxKeys; },
    async getProgramAccounts(program, filters, slice) {
      const v = get(key("getProgramAccounts", program, filters, slice ?? null)) as { pubkey: string; data: string }[];
      return v.map((x) => ({ pubkey: x.pubkey, data: fromHex(x.data) }));
    },
  };
}
