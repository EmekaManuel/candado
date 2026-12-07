import { useCallback, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  AuthorityKind, CandadoTxError, DEFAULT_EXPIRY_SLOTS, PROGRAM_ID, fetchVault, runFalconAction, toHex,
  transferSolSpec, vaultSignerAddress, type FalconAuthorization, type FalconSigner, type SentTx,
} from "@candado/sdk";
import { isValidAddress } from "@candado/sdk/scan";
import { beaconVersion, devnet, mintDemoTokens, newBufferDraft, readRegistry, upgradeBeacon, type BufferDraft } from "./chain";
import { appPath, Link } from "./routing";
import { matchesVault, Receipt, useRequest, useSession, WalletNeeded } from "./session";
import { Banner, Button, Dialog, Icon, KeyFingerprint, SignatureCheck, StatusBadge, formatNumber, short, type IconName } from "./ui";

const modes = {
  beacon: { label: "Upgrade program", title: "Beacon v1 → v2", icon: "upload", action: "Upgrade with both keys" },
  mint: { label: "Mint tokens", title: "Mint to your wallet", icon: "coins", action: "Mint with both keys" },
  transfer: { label: "Transfer", title: "Transfer devnet SOL", icon: "arrowRight", action: "Transfer with both keys" },
} satisfies Record<string, { label: string; title: string; icon: IconName; action: string }>;
type Mode = keyof typeof modes;
interface ActionResult { target: string; vault: string; receipt: SentTx; rejected: boolean; readBack?: boolean; detail?: string }
interface Prepared { target: string; vault: string; proof: FalconAuthorization }

function solLamports(input: string) {
  if (!/^\d{1,10}(?:\.\d{1,9})?$/.test(input)) return 0n;
  const [whole, fraction = ""] = input.split(".");
  return BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
}

export function UseScreen({ visible }: { visible: boolean }) {
  const { ctx, vault, falcon, run, busy, vaultVersion, refreshVault, demoBeacon, demoMint } = useSession();
  const [mode, setMode] = useState<Mode>("beacon");
  const [picked, setPicked] = useState<Partial<Record<Mode, string>>>({});
  const [amount, setAmount] = useState("1000");
  const [sol, setSol] = useState("0.001");
  const [destination, setDestination] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [last, setLast] = useState<Partial<Record<Mode, ActionResult>>>({});
  const [prepared, setPrepared] = useState<Partial<Record<Mode, Prepared>>>({});
  const [changes, setChanges] = useState<Record<string, { before: string; after?: string }>>({});
  const drafts = useRef(new Map<string, BufferDraft>());

  const vaultKey = vault?.address.toBase58();
  const walletKey = ctx?.wallet.publicKey.toBase58();
  const treasury = vault ? vaultSignerAddress(vault.address) : null;
  const treasuryKey = treasury?.toBase58();
  const load = useCallback(() => readRegistry(new PublicKey(vaultKey!)), [vaultKey]);
  const loadBalance = useCallback(() => devnet.getBalance(new PublicKey(treasuryKey!)), [treasuryKey]);
  const registry = useRequest(visible && vaultKey && mode !== "transfer" ? load : null, vaultVersion);
  const balance = useRequest(visible && treasuryKey && mode === "transfer" ? loadBalance : null, vaultVersion);
  const kind = mode === "beacon" ? AuthorityKind.ProgramUpgrade : AuthorityKind.MintAuthority;
  const options = registry.data?.filter(record => record.kind === kind && record.held) ?? [];
  const preferred = picked[mode] ?? (mode === "beacon" ? demoBeacon : demoMint);
  const asset = options.find(record => record.asset.toBase58() === preferred)?.asset ?? options[0]?.asset;
  const assetKey = asset?.toBase58();
  const to = destination.trim();
  const target = mode === "transfer" ? to + ":" + sol : mode === "mint" ? assetKey + ":" + amount : assetKey ?? "";
  const result = last[mode]?.target === target && last[mode]?.vault === vaultKey ? last[mode] : undefined;
  const proof = prepared[mode]?.target === target && prepared[mode]?.vault === vaultKey ? prepared[mode]?.proof : undefined;
  const owner = !!vault && !!walletKey && vault.owner.toBase58() === walletKey;
  const ready = vault?.status === "Active" && owner && matchesVault(vault, falcon);
  const mintAmount = /^\d{1,20}$/.test(amount) ? BigInt(amount) : 0n;
  const lamports = solLamports(sol);
  const validMint = mintAmount > 0n && mintAmount <= 0xffffffffffffffffn;
  const validTransfer = isValidAddress(to) && to !== treasuryKey && lamports > 0n && balance.data !== undefined && lamports <= BigInt(balance.data);
  const loadVersion = useCallback(() => beaconVersion(devnet, new PublicKey(assetKey!), new PublicKey(walletKey!)), [assetKey, walletKey]);
  const version = useRequest(visible && mode === "beacon" && assetKey && walletKey ? loadVersion : null, vaultVersion);
  const change = assetKey ? changes[assetKey] : undefined;
  const alreadyUpgraded = version.data === "beacon v2" || !!change;
  const enabled = !busy && ready && (mode === "transfer" ? validTransfer : !!asset && (mode === "mint" ? validMint : !alreadyUpgraded));
  const settings = modes[mode];

  function execute(reject: boolean) {
    setConfirming(false);
    if (!enabled || !ctx || !vault || !falcon || !vaultKey) return;
    void run("Checking the owner, authority and Falcon key", async progress => {
      const current = await fetchVault(ctx.connection, vault.address);
      if (current?.status !== "Active" || !current.owner.equals(ctx.wallet.publicKey) || !matchesVault(current, falcon)) {
        throw new Error("Connect the current vault owner and import its matching Falcon backup.");
      }
      const signer: FalconSigner = reject ? {
        publicKey: falcon.publicKey,
        async sign(message) {
          const signature = await falcon.sign(message);
          signature[0] ^= 1;
          return signature;
        },
      } : falcon;
      const onAuthorization = (proof: FalconAuthorization) =>
        setPrepared(previous => ({ ...previous, [mode]: { vault: vaultKey, target, proof } }));
      let before: string | undefined;
      let receipt: SentTx;
      const bufferKey = vaultKey + ":" + assetKey + ":" + walletKey;
      try {
        if (mode === "beacon" && asset) {
          before = await beaconVersion(ctx.connection, asset, ctx.wallet.publicKey);
          if (before !== "beacon v1") throw new Error("Choose a deployed beacon v1 demo to run this upgrade.");
          let draft = drafts.current.get(bufferKey);
          if (!draft) {
            draft = newBufferDraft(ctx.wallet.publicKey);
            drafts.current.set(bufferKey, draft);
          }
          receipt = await upgradeBeacon(ctx, vault.address, asset, draft, signer, reject, progress, onAuthorization);
          drafts.current.delete(bufferKey);
        } else if (mode === "mint" && asset) {
          progress(reject ? "Approve the invalid signature test" : "Approve minting with both keys");
          receipt = await mintDemoTokens(ctx, vault.address, asset, mintAmount, signer, reject, onAuthorization);
        } else {
          progress(reject ? "Approve the invalid signature test" : "Approve the devnet transfer");
          const spec = transferSolSpec({ vault: vault.address, owner: ctx.wallet.publicKey, to: new PublicKey(to), lamports });
          receipt = await runFalconAction(ctx, spec, signer, { skipPreflight: reject, onAuthorization });
        }
      } catch (error) {
        if (!reject || !(error instanceof CandadoTxError) || error.errorName !== "BadFalconSignature" || !error.receipt) throw error;
        const message = error.logs.find(line => line.includes("Error Message: "))?.split("Error Message: ")[1];
        const receipt = error.receipt;
        // Only claim "onchain" once the failed transaction has been read back from devnet history.
        const readBack = !!receipt.logs?.length;
        setLast(previous => ({ ...previous, [mode]: { target, vault: vaultKey, receipt, rejected: true, readBack,
          detail: readBack ? message ?? "The Falcon-512 signature was rejected. Devnet rolled back the action."
            : "The RPC reported this rejection, but devnet history does not hold the transaction yet, so the explorer link may not open. Try again for a receipt." } }));
        refreshVault();
        return;
      }
      if (reject) throw new Error("The invalid Falcon signature unexpectedly succeeded. Stop using this vault.");
      setLast(previous => ({ ...previous, [mode]: { target, vault: vaultKey, receipt, rejected: false } }));
      refreshVault();
      if (mode === "beacon" && before && asset && assetKey) {
        setChanges(previous => ({ ...previous, [assetKey]: { before } }));
        progress("Checking beacon’s new log on devnet");
        for (let attempt = 0; attempt < 5; attempt++) {
          const after = await beaconVersion(ctx.connection, asset, ctx.wallet.publicKey).catch(() => undefined);
          if (after === "beacon v2") {
            setChanges(previous => ({ ...previous, [assetKey]: { before, after } }));
            break;
          }
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
    });
  }

  const after = change?.after ?? (change && version.data === "beacon v2" ? version.data : undefined);
  return <div className="app-stack">
    <div className="cd-seg app-use-selector" role="group" aria-label="Vault action">
      {(Object.keys(modes) as Mode[]).map(key => <button type="button" key={key} className={mode === key ? "on" : undefined} aria-pressed={mode === key} disabled={busy} onClick={() => setMode(key)}><Icon name={modes[key].icon} size={14} />{modes[key].label}</button>)}
    </div>
    <div className="cd-cols app-workflow-cols">
      <div className="app-stack">
        {!vault && <Banner title="Open or create a vault."><Link className="cd-link" href={appPath("lock")}>Set up a vault</Link> or <Link className="cd-link" href={appPath("vault")}>open an existing vault</Link>.</Banner>}
        {vault && !ctx && <WalletNeeded>The vault owner approves these actions.</WalletNeeded>}
        {vault && ctx && !owner && <Banner tone="warning">Connect the current vault owner to approve actions.</Banner>}
        {vault && owner && !matchesVault(vault, falcon) && <Banner tone="warning">Load the matching Falcon backup in <Link className="cd-link" href={appPath("lock")}>Lock</Link>.</Banner>}
        <section className="cd-panel">
          <h2 className="cd-title cd-flush">{settings.title}</h2>
          {mode === "transfer" ? <>
            {treasuryKey && <KeyFingerprint label="Treasury address" value={treasuryKey} />}
            <p className="cd-body-sm cd-muted cd-flush">{balance.data === undefined ? "Send devnet SOL to the treasury address to fund a transfer." : "Treasury balance · " + (balance.data / 1_000_000_000) + " devnet SOL"}</p>
            {balance.error && <Banner tone="warning">{balance.error} <button type="button" className="app-text-btn" onClick={refreshVault}>Refresh balance</button></Banner>}
            <label className="cd-field cd-label">Recipient address<input className="app-input cd-mono" value={destination} autoComplete="off" spellCheck={false} disabled={busy} onChange={event => setDestination(event.target.value)} /></label>
            <label className="cd-field cd-label">Amount (SOL)<input className="app-input cd-mono" inputMode="decimal" value={sol} disabled={busy} onChange={event => setSol(event.target.value)} /></label>
          </> : <>
            {registry.loading && <p className="cd-body-sm cd-muted cd-flush" role="status">Reading registered authorities…</p>}
            {registry.error && <Banner tone="warning">{registry.error} <button type="button" className="app-text-btn" onClick={refreshVault}>Refresh</button></Banner>}
            {vault && !registry.loading && !registry.error && !options.length && <Banner>Lock and register a {mode === "beacon" ? "demo beacon" : "mint authority"} in <Link className="cd-link" href={appPath("lock")}>Lock</Link>.</Banner>}
            {!!options.length && <label className="cd-field cd-label">{mode === "beacon" ? "Registered program" : "Registered mint"}
              <select className="app-input cd-mono" value={assetKey} disabled={busy} onChange={event => {
                const value = event.currentTarget.value;
                setPicked(previous => ({ ...previous, [mode]: value }));
              }}>{options.map(record => <option key={record.asset.toBase58()} value={record.asset.toBase58()}>{short(record.asset.toBase58(), 8)}</option>)}</select>
            </label>}
            {assetKey && <KeyFingerprint label={mode === "beacon" ? "Program address" : "Mint address"} value={assetKey} />}
            {mode === "beacon" ? <p className="cd-body-sm cd-muted cd-flush">New code · bundled beacon v2. Compare its ping logs after the upgrade.</p>
              : <label className="cd-field cd-label">Amount (base units)<input className="app-input cd-mono" inputMode="numeric" value={amount} aria-invalid={!validMint} disabled={busy} onChange={event => setAmount(event.target.value)} /></label>}
          </>}
          <div className="app-actions">
            <Button icon={settings.icon} disabled={!enabled} onClick={() => execute(false)}>{settings.action}</Button>
            <Button variant="danger" icon="x" disabled={!enabled} onClick={() => setConfirming(true)}>Try without Falcon</Button>
          </div>
        </section>
        <SignatureCheck cu={result?.receipt.computeUnits} rows={[
          { scheme: "Ed25519", detail: "Vault owner’s wallet", state: result ? "verified" : "pending" },
          { scheme: "Falcon-512", detail: "Post-quantum signature checked by the program", state: result ? result.rejected ? "failed" : "verified" : "pending" },
        ]} />
        {result && <Receipt receipt={result.receipt} ok={!result.rejected} detail={result.detail}
          title={result.rejected ? result.readBack ? "Rejected onchain · BadFalconSignature" : "Rejected · BadFalconSignature (RPC status)" : "Ed25519 ✓ + Falcon-512 ✓ verified onchain"} />}
        {mode === "beacon" && <section className="cd-panel">
          <div className="app-panel-heading"><h2 className="cd-title cd-flush">Beacon ping</h2><Icon name="lattice" className="cd-muted" /></div>
          <div className="app-console"><span className="cd-label">{change ? "Before" : "Current devnet log"}</span><code>{change?.before ?? version.data ?? (version.loading ? "Reading the log…" : "Waiting for a demo beacon")}</code>
            {change && <><span className="cd-label">After</span><code className={after ? "app-verified" : undefined}>{after ?? "Waiting for the v2 log…"}</code></>}</div>
          {version.error && <Banner tone="warning">{version.error}</Banner>}
          {asset && walletKey && <div className="app-actions"><Button size="md" variant="ghost" icon="refresh" disabled={busy} onClick={refreshVault}>Refresh log</Button></div>}
        </section>}
      </div>
      <div className="app-stack">
        <section className="cd-panel">
          <div className="app-panel-heading"><h2 className="cd-title cd-flush">{vault?.label || "Vault"}</h2>{vault && <StatusBadge status={vault.status === "Active" ? "locked" : "partial"} label={vault.status === "Active" ? undefined : "Awaiting activation"} />}</div>
          {vault ? <>
            <KeyFingerprint label="Owner" value={vault.owner.toBase58()} scheme="Ed25519" />
            <KeyFingerprint label="Falcon key" value={toHex(vault.falconPubkeyHash)} scheme="Falcon-512" />
            <dl className="cd-kv"><dt>Next nonce</dt><dd>{formatNumber(vault.nonce)}</dd></dl>
            <Link className="cd-link cd-body-sm" href={appPath("vault", vaultKey)}>Open vault <Icon name="external" size={13} /></Link>
          </> : <p className="cd-body-sm cd-muted cd-flush">Select a vault to see its owner and fingerprint.</p>}
        </section>
        <section className="cd-panel">
          <h2 className="cd-title cd-flush">What Falcon signs</h2>
          <dl className="cd-kv">
            <dt>Tag</dt><dd>Candado_V1</dd><dt>Cluster</dt><dd>devnet</dd><dt>Program</dt><dd title={PROGRAM_ID.toBase58()}>{short(PROGRAM_ID.toBase58(), 4)}</dd>
            <dt>Action</dt><dd>{mode === "beacon" ? "Upgrade" : mode === "mint" ? "Mint to" : "Transfer SOL"}</dd>
            <dt>Vault</dt><dd title={vaultKey}>{vaultKey ? short(vaultKey, 4) : "—"}</dd>
            <dt>Nonce</dt><dd>{proof ? formatNumber(proof.nonce) : vault ? formatNumber(vault.nonce) : "—"}</dd>
            <dt>Expiry slot</dt><dd>{proof ? formatNumber(proof.expirySlot) : "+" + DEFAULT_EXPIRY_SLOTS + " slots at signing"}</dd>
          </dl>
          {proof && <KeyFingerprint label="Arguments and accounts hash" value={proof.accountsHash} />}
          {mode === "beacon" && <p className="cd-body-sm cd-muted cd-flush">The upgrade signs the SHA-256 digest of the complete buffer payload.</p>}
          <p className="cd-body-sm cd-muted cd-flush">Changing a bound account or argument invalidates this signature.</p>
        </section>
      </div>
    </div>
    {confirming && <Dialog title="Send a deliberately invalid signature?" onClose={() => setConfirming(false)}>
      <p className="cd-muted cd-flush">Your wallet pays the devnet transaction fee. Candado will show the program’s rejection and the explorer receipt.</p>
      <div className="app-actions"><Button variant="danger" icon="alert" onClick={() => execute(true)}>Send invalid signature</Button><Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button></div>
    </Dialog>}
  </div>;
}
