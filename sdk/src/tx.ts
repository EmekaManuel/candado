import { Connection, Keypair, PublicKey, SendTransactionError, Signer, Transaction, TransactionInstruction } from "@solana/web3.js";
import { DEVNET_GENESIS_HASH, ERROR_NAMES, MAINNET_GENESIS_HASH } from "./constants.js";

/** Minimal wallet: a Keypair wrapper here, or a wallet-adapter wallet in the browser. */
export interface Wallet {
  publicKey: PublicKey;
  signTransaction<T extends Transaction>(tx: T): Promise<T>;
}
export function keypairWallet(kp: Keypair): Wallet {
  return { publicKey: kp.publicKey, async signTransaction(tx) { tx.partialSign(kp); return tx; } };
}

export const LEGACY_TX_LIMIT = 1232;

export class CandadoTxError extends Error {
  constructor(message: string, readonly logs: string[], readonly errorName?: string, readonly receipt?: SentTx) { super(message); this.name = "CandadoTxError"; }
}

/** "Error Code: BadFalconSignature" from Anchor logs, or custom error 0x1770+n. */
export function candadoErrorName(logs: string[] = [], err?: unknown): string | undefined {
  for (const l of logs) {
    const m = /Error Code: (\w+)/.exec(l);
    if (m) return m[1];
  }
  const s = JSON.stringify(err ?? "");
  const c = /"Custom":(\d+)/.exec(s);
  if (c) return ERROR_NAMES[Number(c[1]) - 6000] ?? `Custom(${c[1]})`;
  return undefined;
}

const checked = new WeakMap<Connection, Promise<void>>();
/** Throws unless the RPC is devnet. Candado and its CLI never touch mainnet with writes. */
export function assertDevnet(connection: Connection): Promise<void> {
  let p = checked.get(connection);
  if (!p) {
    p = connection.getGenesisHash().then((g) => {
      if (g === MAINNET_GENESIS_HASH) throw new Error("refusing to run against mainnet-beta: Candado is devnet only (unaudited)");
      if (g !== DEVNET_GENESIS_HASH) throw new Error(`refusing: RPC genesis ${g} is not devnet`);
    });
    checked.set(connection, p);
    p.catch(() => checked.delete(connection));
  }
  return p;
}

export interface SentTx { signature: string; size: number; computeUnits?: number; logs?: string[] }

async function build(connection: Connection, wallet: Wallet, ixs: TransactionInstruction[], extraSigners: Signer[]) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
  if (extraSigners.length) tx.partialSign(...extraSigners);
  const signed = await wallet.signTransaction(tx);
  const raw = signed.serialize();
  if (raw.length > LEGACY_TX_LIMIT) throw new Error(`transaction is ${raw.length} B, over the ${LEGACY_TX_LIMIT} B legacy limit`);
  return { signed, raw, blockhash, lastValidBlockHeight };
}

/** Sign, send and confirm one transaction. Throws CandadoTxError with the decoded program error. */
export async function sendTx(connection: Connection, wallet: Wallet, ixs: TransactionInstruction[], extraSigners: Signer[] = [], options: { skipPreflight?: boolean } = {}): Promise<SentTx> {
  await assertDevnet(connection);
  const { raw, blockhash, lastValidBlockHeight } = await build(connection, wallet, ixs, extraSigners);
  let signature: string;
  try {
    signature = await connection.sendRawTransaction(raw, { preflightCommitment: "confirmed", maxRetries: 5, skipPreflight: options.skipPreflight });
  } catch (e) {
    const logs = e instanceof SendTransactionError ? (await e.getLogs(connection).catch(() => [])) ?? [] : [];
    const name = candadoErrorName(logs, e);
    throw new CandadoTxError(name ? `transaction rejected: ${name}` : String((e as Error).message ?? e), logs, name);
  }
  let confirmedError: unknown;
  let confirmationFailure: unknown;
  try {
    confirmedError = (await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed")).value.err;
  } catch (error) {
    // web3.js can reject with the raw TransactionError when its status poll observes a failed transaction.
    if (error && typeof error === "object" && "InstructionError" in error) confirmedError = error;
    else confirmationFailure = error;
  }
  const readTransaction = () => connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
  let t = await readTransaction();
  // A failed transaction can take a few seconds to reach history; a receipt without logs means it was never read back.
  for (let attempt = 0; !t && confirmedError && attempt < 6; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    t = await readTransaction();
  }
  const receipt = { signature, size: raw.length, computeUnits: t?.meta?.computeUnitsConsumed ?? undefined, logs: t?.meta?.logMessages ?? undefined };
  const transactionError = t?.meta?.err ?? confirmedError;
  if (transactionError) {
    const logs = receipt.logs ?? [];
    const name = candadoErrorName(logs, transactionError);
    throw new CandadoTxError(`transaction failed: ${name ?? JSON.stringify(transactionError)}`, logs, name, receipt);
  }
  if (confirmationFailure && !t?.meta) throw confirmationFailure;
  return receipt;
}

export interface Simulated { ok: boolean; errorName?: string; logs: string[]; computeUnits?: number; size: number }
/** Simulate without sending (used for "try without Falcon": shows the rejection without paying fees). */
export async function simulateTx(connection: Connection, wallet: Wallet, ixs: TransactionInstruction[]): Promise<Simulated> {
  await assertDevnet(connection);
  const { signed, raw } = await build(connection, wallet, ixs, []);
  const r = await connection.simulateTransaction(signed);
  const logs = r.value.logs ?? [];
  return { ok: !r.value.err, errorName: r.value.err ? candadoErrorName(logs, r.value.err) : undefined, logs, computeUnits: r.value.unitsConsumed, size: raw.length };
}

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddress = (a: PublicKey | string) => `https://explorer.solana.com/address/${a.toString()}?cluster=devnet`;
