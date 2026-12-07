import { createContext, useContext, useEffect, useRef, useState } from "react";
import { CandadoTxError, explorerTx, toHex, type FalconKeypair, type SentTx, type VaultState } from "@candado/sdk";
import type { PublicKey } from "@solana/web3.js";
import type { AuthorityItem, Cluster, ScanReport } from "@candado/sdk/scan";
import type { BrowserCtx } from "./chain";
import { Banner, TxResult } from "./ui";

export { navigate } from "./routing";
export type Progress = (label: string) => void;
export type Run = (label: string, task: (progress: Progress) => Promise<void>) => Promise<void>;

interface Session {
  ctx: BrowserCtx | null;
  busy: boolean;
  run: Run;
  openWallet: () => void;
  address: PublicKey | null;
  vault: VaultState | null;
  vaultError: string;
  vaultLoading: boolean;
  vaultVersion: number;
  selectVault: (address: string) => void;
  refreshVault: () => void;
  falcon: FalconKeypair | null;
  setFalcon: (key: FalconKeypair | null) => void;
  selected: AuthorityItem | null;
  selectAuthority: (item: AuthorityItem | null) => void;
  scan: (address: string, cluster: Cluster, vault?: string) => Promise<ScanReport | null>;
  recentLock: string;
  setRecentLock: (asset: string) => void;
  demoBeacon: string;
  setDemoBeacon: (program: string) => void;
  demoMint: string;
  setDemoMint: (mint: string) => void;
}

export const SessionContext = createContext<Session | null>(null);
export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Candado session is unavailable.");
  return value;
}

export const matchesVault = (vault: VaultState, falcon: FalconKeypair | null) =>
  !!falcon && toHex(vault.falconPubkeyHash) === toHex(falcon.publicKeyHash);

export function errorMessage(error: unknown): string {
  if (error instanceof CandadoTxError) {
    switch (error.errorName) {
      case "BadFalconSignature": return "The Falcon-512 signature didn’t match the vault key.";
      case "StaleNonce": return "The vault changed while you were signing. Refresh and try again.";
      case "Expired": return "The Falcon signature expired. Approve a new transaction.";
      case "WrongAuthority": return "The onchain authority changed. Scan the asset again.";
      case "NotOwner": return "Connect the wallet that owns this vault.";
      case "RecoveryAlreadyPending": return "A recovery is already pending. Refresh the vault to see it.";
      case "RecoveryNotReady": return "Devnet’s recovery delay is still running. Try again when the timer reaches zero.";
      case "RecoveryWindowClosed": return "The cancellation window ended. A funded wallet can now complete recovery.";
    }
  }
  const message = error instanceof Error ? error.message : String(error);
  if (/\b429\b|too many requests/i.test(message)) return "The devnet RPC is busy. Try again in a few seconds.";
  if (/reject|denied|declined/i.test(message) && /user|wallet/i.test(message)) return "Wallet approval was declined. You can try again.";
  if (/attempt to debit|insufficient funds/i.test(message)) return "This wallet needs more devnet SOL for rent and transaction fees.";
  return message;
}

export function useOperation() {
  const locked = useRef(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const run: Run = async (label, task) => {
    if (locked.current) return;
    locked.current = true;
    setProgress(label);
    setError("");
    try { await task(setProgress); }
    catch (error) { setError(errorMessage(error)); }
    finally { locked.current = false; setProgress(""); }
  };
  return { run, progress, error, clearError: () => setError("") };
}

export function useRequest<T>(load: (() => Promise<T>) | null, version: number) {
  const [state, setState] = useState<{ load: typeof load; data?: T; error: string; loading: boolean }>({ load, error: "", loading: !!load });
  useEffect(() => {
    if (!load) return;
    let cancelled = false;
    setState(previous => ({ load, data: previous.load === load ? previous.data : undefined, error: "", loading: true }));
    void load().then(data => {
      if (!cancelled) setState({ load, data, error: "", loading: false });
    }, error => {
      if (!cancelled) setState(previous => ({ ...previous, error: errorMessage(error), loading: false }));
    });
    return () => { cancelled = true; };
  }, [load, version]);
  return !load || state.load !== load ? { data: undefined, loading: !!load, error: "" } : state;
}

export function Receipt({ title, receipt, ok = true, detail }: { title: string; receipt: SentTx; ok?: boolean; detail?: string }) {
  return <TxResult title={title} ok={ok} detail={detail ?? (receipt.computeUnits === undefined ? "Compute units are available in the explorer when the RPC indexes this transaction." : undefined)} cu={receipt.computeUnits} signature={receipt.signature} href={explorerTx(receipt.signature)} />;
}

export function WalletNeeded({ children }: { children: string }) {
  const { openWallet } = useSession();
  return <Banner title={children}><button className="app-text-btn" type="button" onClick={openWallet}>Connect a devnet wallet</button></Banner>;
}

export function readPublicSetting(key: string, storage: "localStorage" | "sessionStorage" = "sessionStorage") {
  try { return window[storage].getItem("candado:" + key) ?? ""; } catch { return ""; }
}
export function writePublicSetting(key: string, value: string, storage: "localStorage" | "sessionStorage" = "sessionStorage") {
  try {
    if (value) window[storage].setItem("candado:" + key, value);
    else window[storage].removeItem("candado:" + key);
  } catch { /* Private browsing can disable storage. */ }
}
