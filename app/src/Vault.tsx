import { useCallback, useEffect, useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  FalconKeypair, cancelRecovery, completeRecovery, encryptFalconKey, explorerTx, fetchVault, rotateFalconKey,
  rotateOwner, startRecovery, toHex,
  type PendingRecovery, type SentTx,
} from "@candado/sdk";
import { isValidAddress } from "@candado/sdk/scan";
import { authorityNames, clockTime, devnet, readEvents, readRegistry, type VaultEvent } from "./chain";
import { download, wasmOptions } from "./Lock";
import { appPath, Link, navigate, useRoute } from "./routing";
import { errorMessage, matchesVault, Receipt, useRequest, useSession, WalletNeeded } from "./session";
import { Banner, Button, CheckStep, Dialog, Icon, KeyFingerprint, SignatureCheck, StatusBadge, StatusTile, formatNumber, short } from "./ui";

function useSecondsLeft(pending: PendingRecovery | null | undefined) {
  const [remaining, setRemaining] = useState<{ eta: bigint; seconds: number } | null>(null);
  const eta = pending?.etaUnix;
  useEffect(() => {
    if (eta === undefined) return;
    let alive = true;
    let chain: { time: number; readAt: number } | null = null;
    function tick() {
      if (alive && chain) setRemaining({ eta: eta!, seconds: Math.max(0, Number(eta) - chain.time - Math.floor((performance.now() - chain.readAt) / 1000)) });
    }
    async function sync() {
      try {
        const time = await clockTime(devnet);
        chain = { time, readAt: performance.now() };
        tick();
      } catch { /* Keep the last confirmed clock while RPC is unavailable. */ }
    }
    void sync();
    const interval = window.setInterval(tick, 500);
    const resync = window.setInterval(() => void sync(), 10_000);
    return () => { alive = false; window.clearInterval(interval); window.clearInterval(resync); };
  }, [eta]);
  return remaining?.eta === eta ? remaining?.seconds : undefined;
}

function clockLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor(seconds % 3600 / 60);
  const secs = Math.floor(seconds % 60);
  return [hours ? hours.toString() : undefined, mins.toString().padStart(2, "0"), secs.toString().padStart(2, "0")].filter(Boolean).join(":");
}

function RecoveryCountdown({ pending, total, demo, busy, canCancel, canComplete, onCancel, onComplete }: {
  pending: PendingRecovery; total: number; demo: boolean; busy: boolean;
  canCancel: boolean; canComplete: boolean; onCancel: () => void; onComplete: () => void;
}) {
  const seconds = useSecondsLeft(pending);
  const ready = seconds === 0;
  const progress = seconds === undefined ? 0 : Math.max(0, Math.min(100, Math.round(100 * (1 - seconds / total))));
  return <section className={"cd-panel cd-recovery cd-tone-" + (ready ? "locked" : "partial")}>
    <div className="cd-recovery-head">
      <h2 className="cd-eyebrow cd-flush">Recovery</h2><span className="cd-score-word"><Icon name={ready ? "check" : "clock"} />{ready ? "Ready to complete" : "Delay in progress"}</span>
      {demo && <span className="cd-chip">Demo delay · {total}s</span>}
    </div>
    <div className="cd-recovery-time" role="timer" aria-label="Recovery time remaining">{seconds === undefined ? "—:—" : clockLabel(seconds)}</div>
    <div className="cd-meter" role="progressbar" aria-label="Recovery delay elapsed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: progress + "%" }} /></div>
    <p className="cd-body cd-flush">{seconds === undefined ? "Waiting for the devnet clock."
      : ready ? "The delay has passed. Any connected wallet can complete the recovery."
        : "The Falcon key started recovery. The current owner can cancel before the delay ends."}</p>
    <KeyFingerprint label="New owner" value={pending.newOwner.toBase58()} scheme="Ed25519" />
    <div className="app-actions">
      {ready && <Button icon="key" disabled={!canComplete || busy} onClick={onComplete}>Complete recovery</Button>}
      {!ready && canCancel && <Button variant="secondary" icon="x" disabled={busy} onClick={onCancel}>Cancel recovery</Button>}
      {!ready && !canCancel && <span className="cd-muted cd-body-sm">Only the current owner can cancel.</span>}
    </div>
  </section>;
}

export function RecoverScreen() {
  const { ctx, vault, vaultError, vaultVersion, refreshVault, selectVault, falcon, busy, run } = useSession();
  const [input, setInput] = useState("");
  const [confirmOwner, setConfirmOwner] = useState<PublicKey | null>(null);
  const [response, setResponse] = useState<{ vault: string; action: "start" | "cancel" | "complete"; tx: SentTx; owner?: string }>();
  const owner = !!ctx && !!vault && vault.owner.equals(ctx.wallet.publicKey);
  const result = response?.vault === vault?.address.toBase58() ? response : undefined;
  const key = vault?.address.toBase58();
  const loadEvents = useCallback(() => readEvents(new PublicKey(key!), undefined, 4), [key]);
  const activity = useRequest(key ? loadEvents : null, vaultVersion);

  function confirmStart() {
    const raw = input.trim();
    if (isValidAddress(raw)) {
      const address = new PublicKey(raw);
      if (!address.equals(SystemProgram.programId) && !address.equals(vault?.owner ?? SystemProgram.programId) && PublicKey.isOnCurve(address.toBytes())) {
        setConfirmOwner(address);
        return;
      }
    }
    void run("Checking the new owner", async () => { throw new Error("Enter a different Ed25519 wallet address that you control."); });
  }

  function recover(action: "start" | "cancel" | "complete", newOwner?: PublicKey) {
    setConfirmOwner(null);
    if (!ctx || !vault) return;
    const address = vault.address;
    selectVault(address.toBase58());
    const labels = { start: "Starting recovery with Falcon", cancel: "Cancelling as the vault owner", complete: "Completing recovery on devnet" };
    void run(labels[action], async () => {
      try {
        const liveVault = await fetchVault(ctx.connection, address);
        if (!liveVault || liveVault.status !== "Active") throw new Error("Open an active devnet vault to recover.");
        if (action === "start") {
          if (!newOwner || newOwner.equals(liveVault.owner) || !falcon || !matchesVault(liveVault, falcon)) throw new Error("Use the matching Falcon backup and a different wallet address.");
          if (liveVault.pendingRecovery) throw new Error("A recovery is already pending.");
          const tx = await startRecovery(ctx, { vault: address, newOwner, falcon });
          setResponse({ vault: address.toBase58(), action, tx });
          setInput("");
        } else if (action === "cancel") {
          if (!liveVault.owner.equals(ctx.wallet.publicKey)) throw new Error("Only the vault owner can cancel recovery.");
          const tx = await cancelRecovery(ctx, { vault: address });
          setResponse({ vault: address.toBase58(), action, tx });
        } else {
          if (!liveVault.pendingRecovery) throw new Error("This vault has no pending recovery.");
          const tx = await completeRecovery(ctx, { vault: address });
          const updated = await fetchVault(ctx.connection, address).catch(() => null);
          setResponse({ vault: address.toBase58(), action, tx, owner: updated?.owner.toBase58() });
        }
      } finally {
        refreshVault();
      }
    });
  }

  return <div className="app-stack">
    <Banner tone="warning" title="Simulate: your Ed25519 key is broken.">Use the Falcon key to start recovery. Any funded devnet wallet can pay the transaction fee.</Banner>
    {vaultError && <Banner tone="danger">{vaultError} <button className="app-text-btn" type="button" onClick={refreshVault}>Refresh vault</button></Banner>}
    <div className="cd-cols app-workflow-cols">
      <div className="app-stack">
        {!vault && !vaultError && <Banner title="Open a vault."><Link className="cd-link" href={appPath("vault")}>Find an existing vault</Link> or <Link className="cd-link" href={appPath("lock")}>set up a demo vault</Link>.</Banner>}
        {vault && !ctx && <WalletNeeded>A wallet pays the devnet fee.</WalletNeeded>}
        {vault?.status === "Pending" && <Banner tone="warning">Activate this vault in <Link className="cd-link" href={appPath("lock")}>Lock</Link> before starting recovery.</Banner>}
        {vault?.pendingRecovery ? <RecoveryCountdown key={vault.address.toBase58() + vault.pendingRecovery.etaUnix.toString()} pending={vault.pendingRecovery}
          total={Number(vault.recoveryDelaySecs)} demo={vault.demo} canCancel={owner} canComplete={!!ctx} busy={busy}
          onCancel={() => recover("cancel")} onComplete={() => recover("complete")} />
          : <section className="cd-panel">
            <h2 className="cd-title cd-flush">Start Falcon recovery</h2>
            {vault && <KeyFingerprint label="Current owner" value={vault.owner.toBase58()} scheme="Ed25519" />}
            {vault && <p className="cd-body-sm cd-muted cd-flush">{vault.demo ? "Demo delay" : "Recovery delay"} · {formatNumber(vault.recoveryDelaySecs)} seconds</p>}
            {vault?.status === "Active" && !matchesVault(vault, falcon) && <Banner tone="warning">Load the matching Falcon backup in <Link className="cd-link" href={appPath("lock")}>Lock</Link>.</Banner>}
            <form className="app-form" onSubmit={event => { event.preventDefault(); confirmStart(); }}>
              <label className="cd-field cd-label">New owner address<input className="app-input cd-mono" value={input} onChange={event => setInput(event.target.value)}
                autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Paste a second wallet address you control" required /></label>
              <div className="app-actions"><Button type="submit" icon="key" disabled={busy || !ctx || vault?.status !== "Active" || !matchesVault(vault, falcon) || !input}>Start recovery</Button></div>
            </form>
          </section>}
        <SignatureCheck title="Recovery authorization" cu={result?.action === "start" ? result.tx.computeUnits : undefined} rows={[
          { scheme: "Ed25519", detail: "A wallet signs to pay the fee", state: "missing" },
          { scheme: "Falcon-512", detail: "The vault’s key authorizes recovery", state: result?.action === "start" || vault?.pendingRecovery ? "verified" : "pending" },
        ]} />
        {result && <Receipt receipt={result.tx} title={{ start: "Falcon-only recovery started", cancel: "Recovery cancelled", complete: "Recovery completed" }[result.action]} />}
        {result?.action === "complete" && (result.owner || vault) && <section className="cd-panel"><KeyFingerprint label="New vault owner" value={result.owner ?? vault!.owner.toBase58()} scheme="Ed25519" /></section>}
      </div>
      <div className="app-stack">
        <section className="cd-panel"><h2 className="cd-title cd-flush">How recovery works</h2><ol className="cd-check">
          <CheckStep index={1} state={vault?.pendingRecovery || result?.action === "complete" ? "done" : "now"} title="Start with Falcon only"><p className="cd-muted cd-flush cd-body-sm">A devnet wallet pays the fee. Falcon authorizes the change.</p></CheckStep>
          <CheckStep index={2} state={vault?.pendingRecovery ? "now" : result?.action === "complete" ? "done" : undefined} title="Wait out the public delay"><p className="cd-muted cd-flush cd-body-sm">The current owner can cancel before the delay ends.</p></CheckStep>
          <CheckStep index={3} state={result?.action === "complete" ? "done" : undefined} title="Complete recovery"><p className="cd-muted cd-flush cd-body-sm">A funded wallet completes the change. The proposed owner takes over.</p></CheckStep>
        </ol></section>
        <section className="cd-panel"><div className="app-panel-heading"><h2 className="cd-title cd-flush">Activity</h2>{key && <Link className="cd-link cd-body-sm" href={appPath("vault", key, "#activity")}>View history</Link>}</div>
          <EventLog events={activity.data} loading={activity.loading} error={activity.error} /></section>
      </div>
    </div>
    {confirmOwner && <Dialog title="Start recovery to this wallet?" onClose={() => setConfirmOwner(null)}>
      <KeyFingerprint label="New owner" value={confirmOwner.toBase58()} scheme="Ed25519" />
      <p className="cd-muted cd-flush">Check that you control this address. Completing recovery after the delay transfers ownership of the vault.</p>
      <div className="app-actions"><Button variant="danger" icon="key" onClick={() => recover("start", confirmOwner)}>Confirm Falcon recovery</Button><Button variant="ghost" onClick={() => setConfirmOwner(null)}>Cancel</Button></div>
    </Dialog>}
  </div>;
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dualActions = new Set(["Program upgraded", "Upgrade authority changed", "Tokens minted", "Mint or freeze authority changed", "SOL transferred", "Tokens transferred", "Owner rotated", "Falcon key rotated"]);

function EventLog({ events, loading, error }: { events?: VaultEvent[]; loading: boolean; error: string }) {
  if (error) return <Banner tone="warning">{error}</Banner>;
  if (!events?.length) return <p className="cd-body-sm cd-muted cd-flush">{loading ? "Reading devnet activity…" : "No recent vault transactions."}</p>;
  return <ul className="cd-log">{events.map(event => {
    const status = event.failed ? "exposed" : dualActions.has(event.title) ? "locked" : event.title === "Recovery started" ? "partial" : "immutable";
    const label = event.failed ? "Rejected" : status === "locked" ? "Both keys" : status === "partial" ? "Started" : "Confirmed";
    return <li key={event.signature}>
      <span className="cd-mono cd-muted" title={event.at === null ? undefined : dateTime.format(event.at * 1000)}>{event.at === null ? "—" : timeOnly.format(event.at * 1000)}</span>
      <div className="app-history-kind"><strong>{event.title}</strong>{event.computeUnits !== undefined && <code className="cd-mono cd-muted">{formatNumber(event.computeUnits)} CU</code>}<StatusBadge status={status} label={label} /></div>
      <a className="cd-link cd-mono" target="_blank" rel="noreferrer" href={explorerTx(event.signature)} aria-label={"View transaction " + event.signature + " on Solana Explorer"}>
        <span className="app-event-signature">{short(event.signature, 4)}</span><Icon name="external" size={13} /></a>
    </li>;
  })}</ul>;
}

function RotationDialog({ onClose, onReceipt }: { onClose: () => void; onReceipt: (tx: SentTx, title: string) => void }) {
  const { ctx, vault, falcon, setFalcon, run, busy, refreshVault } = useSession();
  const [mode, setMode] = useState<"owner" | "falcon">("owner");
  const [input, setInput] = useState("");
  const [nextKey, setNextKey] = useState<FalconKeypair>();
  const allowed = !!ctx && vault?.status === "Active" && !vault.pendingRecovery && vault.owner.equals(ctx.wallet.publicKey) && matchesVault(vault, falcon);

  function rotate() {
    if (!ctx || !vault || !falcon || !allowed) return;
    const value = input.trim();
    setInput("");
    void run("Checking vault keys", async progress => {
      const live = await fetchVault(ctx.connection, vault.address);
      if (!live || !matchesVault(live, falcon) || !live.owner.equals(ctx.wallet.publicKey)) throw new Error("Vault authorization changed. Refresh the vault and load its current keys.");
      try {
        if (mode === "owner") {
          if (!isValidAddress(value)) throw new Error("Enter a valid new owner address.");
          const newOwner = new PublicKey(value);
          if (newOwner.equals(SystemProgram.programId) || newOwner.equals(live.owner) || !PublicKey.isOnCurve(newOwner.toBytes())) throw new Error("Enter a different wallet address you control.");
          progress("Approve owner rotation in your wallet");
          const tx = await rotateOwner(ctx, { vault: vault.address, newOwner, falcon });
          onReceipt(tx, "Owner rotated");
        } else {
          let replacement = nextKey;
          if (!replacement) {
            progress("Generating an encrypted backup for the new Falcon key");
            replacement = await FalconKeypair.generate(wasmOptions);
            download(encryptFalconKey(replacement, value), "candado-falcon512-rotated.key.json");
            setNextKey(replacement);
          }
          progress("Approve staging, rotation and activation in your wallet");
          const result = await rotateFalconKey(ctx, { vault: vault.address, oldFalcon: falcon, newFalcon: replacement });
          setFalcon(replacement);
          onReceipt(result.activate, "Falcon key rotated");
        }
        onClose();
      } finally {
        refreshVault();
      }
    });
  }

  return <Dialog title="Rotate vault keys" onClose={onClose}>
    <div className="app-segment" role="group" aria-label="Key to rotate">
      <button type="button" aria-pressed={mode === "owner"} disabled={busy} onClick={() => { setMode("owner"); setInput(""); }}>Owner</button>
      <button type="button" aria-pressed={mode === "falcon"} disabled={busy} onClick={() => { setMode("falcon"); setInput(""); }}>Falcon key</button>
    </div>
    {vault?.pendingRecovery ? <Banner tone="warning">Resolve the pending recovery before rotating keys.</Banner>
      : !allowed && <Banner tone="warning">Connect the owner wallet and load the matching Falcon backup in <Link className="cd-link" href={appPath("lock")} onClick={onClose}>Lock</Link>.</Banner>}
    <p className="cd-body-sm cd-muted cd-flush">{mode === "owner" ? "The new wallet becomes the vault owner as soon as the transaction is confirmed. Use an address you control."
      : "Save the new encrypted backup. The current owner and Falcon key approve three transactions to stage, authorize and activate the replacement."}</p>
    {busy && <p className="cd-body-sm cd-muted cd-flush" role="status">Waiting for the wallet and devnet.</p>}
    <form className="app-form" onSubmit={event => { event.preventDefault(); rotate(); }}>
      {(mode === "owner" || !nextKey) && <label className="cd-field cd-label">{mode === "owner" ? "New owner address" : "New backup passphrase"}
        <input className="app-input" type={mode === "owner" ? "text" : "password"} value={input} onChange={event => setInput(event.target.value)}
          required autoComplete={mode === "owner" ? "off" : "new-password"} minLength={mode === "owner" ? undefined : 8} />
      </label>}
      <div className="app-actions"><Button type="submit" variant="danger" icon="key" disabled={!allowed || busy || (!input && (mode === "owner" || !nextKey))}>{mode === "owner" ? "Rotate owner" : nextKey ? "Retry Falcon rotation" : "Rotate Falcon key"}</Button></div>
    </form>
  </Dialog>;
}

export function VaultScreen() {
  const { vault, vaultError, vaultLoading, vaultVersion, refreshVault, selectVault, selectAuthority, busy } = useSession();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [rotationOpen, setRotationOpen] = useState(false);
  const [rotation, setRotation] = useState<{ vault: string; receipt: SentTx; title: string }>();
  const [older, setOlder] = useState<VaultEvent[]>([]);
  const [olderLoading, setOlderLoading] = useState(false);
  const [olderError, setOlderError] = useState("");
  const [hasMore, setHasMore] = useState(true);
  const route = useRoute();
  const key = vault?.address.toBase58();
  const registry = useCallback(() => readRegistry(new PublicKey(key!)), [key]);
  const events = useCallback(() => readEvents(new PublicKey(key!)), [key]);
  const records = useRequest(key ? registry : null, vaultVersion);
  const activity = useRequest(key ? events : null, vaultVersion);
  useEffect(() => { setOlder([]); setHasMore(true); setOlderError(""); }, [key]);
  useEffect(() => {
    if (key && route.hash === "#activity") window.requestAnimationFrame(() => document.getElementById("activity")?.scrollIntoView());
  }, [key, route.hash]);
  const visibleEvents = [...new Map([...(activity.data ?? []), ...older].map(event => [event.signature, event])).values()];

  function open() {
    const raw = input.trim();
    if (!isValidAddress(raw)) { setError("Enter a valid Candado vault address."); return; }
    setError("");
    selectVault(raw);
    navigate("vault", raw);
    refreshVault();
  }

  async function loadMore() {
    const cursor = visibleEvents.at(-1)?.signature;
    if (!key || !cursor || olderLoading) return;
    setOlderLoading(true);
    setOlderError("");
    try {
      const page = await readEvents(new PublicKey(key), cursor);
      setOlder(previous => [...previous, ...page]);
      setHasMore(page.length === 8);
    } catch (error) {
      setOlderError(errorMessage(error));
    } finally {
      setOlderLoading(false);
    }
  }

  return <>
    {vault && <div className="app-actions app-vault-actions">
      <Button variant="secondary" icon="key" disabled={busy || vault.status !== "Active"} onClick={() => setRotationOpen(true)}>Rotate keys</Button>
      <Link className="cd-btn cd-btn-primary cd-btn-lg site-btn" href={appPath("use", key)}><Icon name="upload" size={15} />New action</Link>
    </div>}
    {vaultError && <Banner tone="danger">{vaultError} <button type="button" className="app-text-btn" onClick={refreshVault}>Refresh</button></Banner>}
    {!vault && !vaultError && <Banner>{vaultLoading ? "Reading the vault from devnet…" : <>No vault is open. Connect its owner, enter its address, or <Link className="cd-link" href={appPath("lock")}>create a devnet vault</Link>.</>}</Banner>}
    {vault && <>
      <div className="cd-specs app-vault-stats">{[
        [records.data ? records.data.filter(item => item.held).length.toString() : "—", "authorities held by this vault"],
        [activity.data ? visibleEvents.filter(event => dualActions.has(event.title) && !event.failed).length.toString() : "—", "dual-signed actions in view"],
        [activity.data ? visibleEvents.filter(event => event.failed).length.toString() : "—", "rejections in view"],
        [formatNumber(vault.recoveryDelaySecs) + " s", vault.demo ? "recovery delay (demo)" : "recovery delay"],
      ].map(([value, label]) => <div key={label}><span className="v">{value}</span><span className="cd-body-sm cd-muted">{label}</span></div>)}</div>
      <div className="cd-grid2">
        <KeyFingerprint label="Owner" value={vault.owner.toBase58()} scheme="Ed25519" />
        <KeyFingerprint label="Falcon key fingerprint" value={toHex(vault.falconPubkeyHash)} scheme="Falcon-512" />
        <KeyFingerprint label="Vault address" value={vault.address.toBase58()} />
        <div className="cd-panel app-vault-meta"><dl className="cd-kv">
          <dt>Next nonce</dt><dd>{formatNumber(vault.nonce)}</dd>
          <dt>Recovery status</dt><dd><Link className="cd-link" href={appPath("recover", key)}><Icon name={vault.pendingRecovery ? "clock" : "shield"} />{vault.pendingRecovery ? "Pending" : "No pending recovery"}</Link></dd>
        </dl>{vault.pendingRecovery && <KeyFingerprint label="Proposed owner" value={vault.pendingRecovery.newOwner.toBase58()} />}</div>
      </div>
      <section className="cd-list" aria-label="Protected authorities">
        <div className="cd-list-head"><h2 className="cd-label cd-flush">Protected authorities</h2><Link className="cd-btn cd-btn-md cd-btn-ghost site-btn" href={appPath("lock")} onClick={() => selectAuthority(null)}><Icon name="lock" size={14} />Lock another</Link></div>
        {records.error && <div className="app-list-empty"><Banner tone="warning">{records.error}</Banner></div>}
        {!records.data?.length && !records.error && <p className="app-list-empty cd-muted cd-flush">{records.loading ? "Reading authority records…" : "This vault has no registered authorities."}</p>}
        {records.data?.map(item => <div className="cd-arow app-vault-record" key={item.asset.toBase58() + item.kind}>
          <StatusTile status={item.held ? "locked" : "unknown"} />
          <div className="cd-arow-main"><div className="cd-arow-title">{authorityNames[item.kind]}</div><span className="cd-body-sm cd-muted">Registered {dateTime.format(item.registeredAt * 1000)}</span></div>
          <KeyFingerprint label="Registered asset" value={item.asset.toBase58()} inline />
          <StatusBadge status={item.held ? (vault.status === "Active" ? "locked" : "partial") : "unknown"} label={item.held ? "Held by vault" : "No longer held"} />
        </div>)}
      </section>
      {rotation?.vault === key && <div className="app-stack"><SignatureCheck title={rotation!.title} cu={rotation!.receipt.computeUnits} rows={[
        { scheme: "Ed25519", detail: "Approved by the vault owner", state: "verified" },
        { scheme: "Falcon-512", detail: "Verified by the Candado program", state: "verified" },
      ]} /><Receipt title={rotation!.title} receipt={rotation!.receipt} /></div>}
      <section id="activity" className="cd-panel app-activity" aria-label="Vault event history">
        <div className="app-panel-heading"><h2 className="cd-title cd-flush">Activity</h2><Button variant="ghost" size="md" icon="refresh" onClick={refreshVault}>Refresh</Button></div>
        <EventLog events={visibleEvents} loading={activity.loading} error={activity.error} />
        {olderError && <Banner tone="warning">{olderError}</Banner>}
        {activity.data && activity.data.length >= 8 && hasMore && <div className="app-actions"><Button variant="secondary" size="md" loading={olderLoading} onClick={() => void loadMore()}>Load older events</Button></div>}
      </section>
    </>}
    <section className="cd-panel">
      <form className="app-lookup" onSubmit={event => { event.preventDefault(); open(); }}>
        <label className="cd-field cd-label" htmlFor="vault-address">Find a devnet vault
          <input id="vault-address" className="app-input cd-mono" placeholder="Paste a vault address" value={input} onChange={event => setInput(event.target.value)} autoComplete="off" spellCheck={false} aria-invalid={!!error} />
        </label>
        <Button variant="secondary" type="submit" icon="search" disabled={!input}>Open vault</Button>
        <Button variant="ghost" onClick={() => { setError(""); setInput(""); selectVault(""); navigate("vault"); refreshVault(); }}>Use connected wallet</Button>
      </form>
      {error && <p className="cd-error cd-flush" role="alert"><Icon name="alert" />{error}</p>}
    </section>
    {rotationOpen && <RotationDialog onClose={() => setRotationOpen(false)} onReceipt={(receipt, title) => { if (key) setRotation({ vault: key, receipt, title }); }} />}
  </>;
}
