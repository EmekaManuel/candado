import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { assertDevnet, fetchVault, vaultAddress, type FalconKeypair } from "@candado/sdk";
import { isValidAddress, type AuthorityItem, type Cluster, type ScanReport } from "@candado/sdk/scan";
import { devnet, scanAddress, type BrowserCtx } from "./chain";
import { LockScreen } from "./Lock";
import { RecoverScreen, VaultScreen } from "./Vault";
import { canLock, ScanScreen } from "./Scan";
import { UseScreen } from "./Use";
import { errorMessage, readPublicSetting, SessionContext, useOperation, useRequest, writePublicSetting } from "./session";
import { appPath, focusScan, Link, useRoute, type Page } from "./routing";
import { Banner, Button, Dialog, Icon, Kbd, KeyFingerprint, Logo, short, type IconName } from "./ui";

const steps = ["scan", "lock", "use", "recover"] as const;
const pages = {
  scan: { label: "Scan", title: "Who could take over this program?", meaning: "See which keys can change a Solana program, mint tokens or freeze balances." },
  lock: { label: "Lock", title: "Put a second lock on an authority", meaning: "Move it into a Candado vault. Future actions need your wallet and your Falcon key." },
  use: { label: "Use", title: "Act with both keys.", meaning: "Your wallet approves the transaction and Solana checks the Falcon-512 signature before the action can run." },
  recover: { label: "Recover", title: "Take back control with your Falcon key", meaning: "The Falcon key can start a public recovery. The current owner can cancel during the delay." },
  vault: { label: "Vaults", title: "Your Candado vault", meaning: "The vault owner and Falcon key control the authorities held by the vault’s signer address." },
};
const navIcons: Record<Page, IconName> = { scan: "search", lock: "lock", use: "upload", recover: "key", vault: "lattice" };

function StepNav({ page, vault }: { page: Page; vault?: string }) {
  const position = steps.findIndex(step => step === page);
  return <nav className="cd-steps" aria-label="Workflow">
    <ol>{steps.map((step, index) => <li key={step} className={"cd-step " + (index === position ? "cd-step-current" : index < position ? "cd-step-done" : "")}>
      <Link href={appPath(step, step === "use" || step === "recover" ? vault : undefined)} aria-current={index === position ? "step" : undefined}><span className="cd-step-num">{index < position ? <Icon name="check" size={12} /> : "0" + (index + 1)}</span><span>{pages[step].label}</span></Link>
    </li>)}</ol>
  </nav>;
}

function WalletPicker({ onClose, busy }: { onClose: () => void; busy: boolean }) {
  const { wallet, wallets, publicKey, select, connect, disconnect, connecting } = useWallet();
  const [requested, setRequested] = useState<Parameters<typeof select>[0]>(null);
  const [error, setError] = useState("");
  const attempted = useRef(false);
  useEffect(() => {
    if (!requested || wallet?.adapter.name !== requested || attempted.current) return;
    attempted.current = true;
    void connect().then(onClose, reason => { setError(errorMessage(reason)); setRequested(null); });
  }, [requested, wallet, connect, onClose]);

  return <Dialog title={publicKey ? "Connected wallet" : "Connect a devnet wallet"} onClose={onClose}>
    {publicKey && <><KeyFingerprint label={wallet?.adapter.name ?? "Wallet"} value={publicKey.toBase58()} />
      <Button variant="secondary" disabled={busy} onClick={() => void disconnect().then(onClose, reason => setError(errorMessage(reason)))}>Disconnect wallet</Button></>}
    {!publicKey && <>
      <p className="cd-muted cd-flush">Use a wallet set to Solana devnet. Only devnet transactions can be sent from Candado.</p>
      <div className="app-wallets">
        {wallets.map(entry => {
          const available = entry.readyState === "Installed" || entry.readyState === "Loadable";
          const adapter = entry.adapter;
          if (!available && !["Phantom", "Solflare"].includes(adapter.name)) return null;
          return <div className="app-wallet-row" key={adapter.name}>
            <img width="22" height="22" src={adapter.icon} alt="" /><span className="cd-grow">{adapter.name}</span>
            {available
              ? <Button variant="secondary" size="md" disabled={busy || connecting || requested !== null} onClick={() => { setError(""); attempted.current = false; setRequested(adapter.name); select(adapter.name); }}>Connect<span className="cd-sr"> {adapter.name}</span></Button>
              : <a className="cd-link" href={adapter.url} target="_blank" rel="noreferrer">Install <Icon name="external" size={13} /></a>}
          </div>;
        })}
      </div>
    </>}
    {error && <Banner tone="danger">{error}</Banner>}
  </Dialog>;
}

export function App() {
  const wallet = useWallet();
  const route = useRoute();
  const { page, param } = route;
  const [mobileNav, setMobileNav] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const closeWallet = useCallback(() => setWalletOpen(false), []);
  const [theme, setTheme] = useState(() => readPublicSetting("theme", "localStorage") === "light" ? "light" : "dark");
  const [falcon, setFalcon] = useState<FalconKeypair | null>(null);
  const [override, setOverride] = useState(() => readPublicSetting("vault"));
  const [vaultVersion, setVaultVersion] = useState(0);
  const [selected, selectAuthority] = useState<AuthorityItem | null>(null);
  const [recentLock, setRecentLock] = useState("");
  const [demoBeacon, updateDemoBeacon] = useState(() => readPublicSetting("demo-beacon"));
  const [demoMint, updateDemoMint] = useState(() => readPublicSetting("demo-mint"));
  const [value, setValue] = useState("");
  const [cluster, setCluster] = useState<Cluster>("devnet");
  const [report, setReport] = useState<ScanReport | null>(null);
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState("");
  const scanId = useRef(0);
  const operation = useOperation();

  const ctx: BrowserCtx | null = wallet.publicKey && wallet.signTransaction ? {
    connection: devnet, wallet: { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction },
    signAll: wallet.signAllTransactions,
  } : null;
  const owner = wallet.publicKey?.toBase58();
  const linkedVault = page !== "lock" && page !== "scan" && isValidAddress(param) ? param : "";
  const address = useMemo(() => {
    if (linkedVault) return new PublicKey(linkedVault);
    if (isValidAddress(override)) return new PublicKey(override);
    return owner ? vaultAddress(new PublicKey(owner), 1) : null;
  }, [linkedVault, override, owner]);
  const loadVault = useCallback(async () => {
    if (!address) return null;
    await assertDevnet(devnet);
    return fetchVault(devnet, address);
  }, [address]);
  const state = useRequest(address ? loadVault : null, vaultVersion);
  const vault = state.data ?? null;
  const refreshVault = () => setVaultVersion(version => version + 1);
  const selectVault = useCallback((value: string) => { writePublicSetting("vault", value); setOverride(value); }, []);
  const setDemoBeacon = (value: string) => { writePublicSetting("demo-beacon", value); updateDemoBeacon(value); };
  const setDemoMint = (value: string) => { writePublicSetting("demo-mint", value); updateDemoMint(value); };

  useEffect(() => { if (linkedVault) selectVault(linkedVault); }, [linkedVault, selectVault]);
  useEffect(() => { setMobileNav(false); }, [route.key]);
  useEffect(() => {
    if (page === "scan" && new URLSearchParams(location.search).has("focus")) document.getElementById("scan-address")?.focus();
  }, [page, route.key]);
  useEffect(() => {
    if (page !== "lock" || !isValidAddress(param)) return;
    let active = true;
    void scanAddress(param, "devnet", address?.toBase58()).then(data => {
      if (active) selectAuthority(previous => previous?.asset === param ? previous : data.items.find(canLock) ?? data.items[0] ?? null);
    }).catch(() => {});
    return () => { active = false; };
  }, [page, param, address]);

  useEffect(() => {
    if (!route.home) document.title = pages[page].label + " · Candado";
  }, [page, route.home]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writePublicSetting("theme", theme, "localStorage");
  }, [theme]);

  useEffect(() => {
    if (page !== "recover" && page !== "vault" && (page !== "use" || !vault?.pendingRecovery)) return;
    const timer = window.setInterval(() => setVaultVersion(version => version + 1), 15_000);
    return () => window.clearInterval(timer);
  }, [page, !!vault?.pendingRecovery]);

  function switchScanCluster(next: Cluster) {
    if (cluster === next) return;
    scanId.current++;
    setCluster(next);
    setScanLoading(false);
    setScanError("");
    setReport(null);
  }

  async function runScan(raw: string, network: Cluster, knownVault = address?.toBase58()) {
    const target = raw.trim();
    const request = ++scanId.current;
    setValue(target);
    setCluster(network);
    setScanError("");
    if (!isValidAddress(target)) {
      setReport(null);
      setScanLoading(false);
      setScanError("Enter a valid Solana program, mint or wallet address.");
      return null;
    }
    if (report?.cluster !== network || report.address !== target) setReport(null);
    setScanLoading(true);
    try {
      const data = await scanAddress(target, network, knownVault);
      if (request !== scanId.current) return null;
      setReport(data);
      return data;
    } catch (error) {
      if (request === scanId.current) setScanError(errorMessage(error));
      return null;
    } finally {
      if (request === scanId.current) setScanLoading(false);
    }
  }

  const info = pages[page];
  const network = page === "scan" ? cluster : "devnet";
  const stepIndex = steps.findIndex(step => step === page);
  const busy = !!operation.progress;
  const vaultKey = address?.toBase58();
  const crumb = page === "lock" && param ? (param === demoBeacon ? "beacon" : short(param, 4))
    : page !== "lock" && page !== "scan" ? vault?.label || (vaultKey ? short(vaultKey, 4) : "") : "";
  const title = page === "lock" && selected && param === selected.asset
    ? (param === demoBeacon ? "Lock beacon’s upgrade authority" : "Lock this " + selected.role)
    : page === "vault" && vault ? vault.label || "Candado vault" : info.title;
  function navLink(to: Page, activity = false) {
    const active = page === to && (activity ? route.hash === "#activity" : route.hash !== "#activity");
    const target = to === "use" || to === "recover" || to === "vault" ? vaultKey : undefined;
    return <Link key={to + String(activity)} href={appPath(to, target, activity ? "#activity" : "")} className={active ? "on" : undefined} aria-current={active ? "page" : undefined}>
      <Icon name={activity ? "clock" : navIcons[to]} size={15} />{activity ? "Activity" : pages[to].label}
    </Link>;
  }
  return <SessionContext.Provider value={{
    ctx, busy, run: operation.run, openWallet: () => setWalletOpen(true),
    address, vault, vaultLoading: state.loading, vaultError: state.error, vaultVersion, selectVault, refreshVault,
    falcon, setFalcon, selected, selectAuthority, scan: runScan, recentLock, setRecentLock,
    demoBeacon, setDemoBeacon, demoMint, setDemoMint,
  }}>
    <div className="cd-app">
    <aside className="cd-side">
      <div className="cd-side-top"><Link href="/" className="app-brand" aria-label="Candado home"><Logo size={20} /></Link></div>
      <button type="button" className="cd-side-search" onClick={focusScan}><Icon name="search" size={14} /><span className="cd-grow">Scan an address</span><Kbd>⌘K</Kbd></button>
      <nav className="cd-side-nav" aria-label="App">
        <span className="cd-eyebrow cd-side-label">Workflow</span>{steps.map(step => navLink(step))}
        <span className="cd-eyebrow cd-side-label">Manage</span>{navLink("vault")}{navLink("vault", true)}
      </nav>
      <div className="cd-side-foot"><Link href="/#developers"><Icon name="external" size={14} />Docs</Link><span className="cd-net"><i />devnet</span></div>
    </aside>
    <div className="cd-main">
    <header className="cd-topbar app-topbar">
      <div className="cd-crumbs"><button type="button" className="cd-iconbtn app-mobile-menu" aria-label="Open app navigation" aria-expanded={mobileNav} onClick={() => setMobileNav(!mobileNav)}><Icon name="menu" /></button>
        <span>{info.label}</span>{crumb && <><span className="cd-muted">/</span><span className="app-crumb-text">{crumb}</span></>}</div>
      <div className="cd-row">
        <button type="button" className="cd-iconbtn" onClick={focusScan} aria-label="Focus scan search"><Icon name="search" size={15} /></button>
        <span className="cd-net"><i className={network === "mainnet" ? "mainnet-dot" : undefined} />{network}</span>
        <Button variant="secondary" size="md" icon="key" onClick={() => setWalletOpen(true)}>{owner ? <span className="cd-mono">{short(owner, 4)}</span> : "Connect wallet"}</Button>
      </div>
    </header>
    {mobileNav && <nav className="cd-side-nav app-mobile-nav" aria-label="App">{steps.map(step => navLink(step))}{navLink("vault")}{navLink("vault", true)}<Link href="/">Candado home</Link></nav>}
    <main className="app-main cd-page" id="main">
      <div className="app-hero cd-page-head">
        <span className="cd-eyebrow">{stepIndex < 0 ? "Devnet / Vault" : "0" + (stepIndex + 1) + " / " + info.label}</span>
        <div className="app-page-title"><h1>{title}</h1>{page === "vault" && vault?.status === "Active" && <span className="cd-score-word cd-tone-locked"><Icon name="lock" />Quantum-locked</span>}</div>
        <p><strong>What this means.</strong> {info.meaning}</p>
        <StepNav page={page} vault={vaultKey} />
      </div>
      {page !== "scan" && page !== "lock" && <Banner title="Devnet only · unaudited.">Candado complements Solana’s native recovery plan.</Banner>}
      {page === "use" && vault?.pendingRecovery && <Banner tone="danger" title="Recovery pending.">The current owner can still use both keys while a recovery is pending. <Link className="cd-link" href={appPath("recover", vaultKey)}>View recovery</Link></Banner>}
      {busy && <div className="app-progress" role="status"><span className="cd-spin" aria-hidden="true" />{operation.progress}</div>}
      {operation.error && <div className="app-error"><Banner tone="danger" title="Couldn’t complete the action.">{operation.error}</Banner><button className="cd-iconbtn" type="button" aria-label="Dismiss error" onClick={operation.clearError}><Icon name="x" /></button></div>}
      {page === "scan" && <ScanScreen value={value} setValue={setValue} cluster={cluster} setCluster={switchScanCluster} report={report} loading={scanLoading} error={scanError} />}
      <div hidden={page !== "lock"}><LockScreen target={page === "lock" ? param : ""} /></div>
      <div hidden={page !== "use"}><UseScreen visible={page === "use"} /></div>
      {page === "recover" && <RecoverScreen />}
      {page === "vault" && <VaultScreen />}
      <footer className="app-footer">
        <span className="cd-muted">Candado · Solana devnet · <a className="cd-link" href="https://www.npmjs.com/package/@candado/sdk" target="_blank" rel="noreferrer">SDK on npm</a></span>
        <button type="button" className="app-text-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? "Light theme" : "Dark theme"}</button>
      </footer>
    </main>
    </div>
    </div>
    {walletOpen && <WalletPicker onClose={closeWallet} busy={busy} />}
  </SessionContext.Provider>;
}
