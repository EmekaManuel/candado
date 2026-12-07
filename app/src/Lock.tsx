import { useEffect, useRef, useState } from "react";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  AuthorityKind, FalconKeypair, MIN_DEMO_RECOVERY_DELAY_SECS, activateVaultSpec, createVaultIx, decryptFalconKey,
  encryptFalconKey, fetchVault, lockMint, lockProgram, runFalconAction, sendTx, toHex, vaultAddress, vaultSignerAddress, type FalconKeyFile, type SentTx,
} from "@candado/sdk";
import { isValidAddress } from "@candado/sdk/scan";
import falconWasm from "falcon512-js/falcon/falcon.wasm?url";
import { createDemoMint, deployBeacon, newBufferDraft, readAuthority, type BufferDraft } from "./chain";
import { canLock, statusFor, titleCase } from "./Scan";
import { appPath, Link, navigate } from "./routing";
import { matchesVault, Receipt, useSession, WalletNeeded } from "./session";
import { Banner, Button, CheckStep, Icon, KeyFingerprint, SignatureCheck, StatusBadge } from "./ui";

export const wasmOptions = { locateFile: () => falconWasm };

function readKeyFile(contents: string) {
  const file = JSON.parse(contents) as Partial<FalconKeyFile> | null;
  const kdf = file?.kdf;
  const hex = (value: unknown, size: number) => typeof value === "string" && value.length === size * 2 && /^[0-9a-f]+$/i.test(value);
  if (file?.type !== "candado-falcon512-key" || file.version !== 1 || !kdf || kdf.name !== "scrypt" ||
    !Number.isSafeInteger(kdf.N) || kdf.N < 2 || kdf.N > 2 ** 17 || (kdf.N & (kdf.N - 1)) !== 0 ||
    !Number.isSafeInteger(kdf.r) || kdf.r < 1 || kdf.r > 8 || !Number.isSafeInteger(kdf.p) || kdf.p < 1 || kdf.p > 2 ||
    kdf.N * kdf.r * kdf.p > 2 ** 20 || !hex(kdf.salt, 16) || file.cipher?.name !== "aes-256-gcm" ||
    !hex(file.cipher.nonce, 12) || !hex(file.publicKey, 897) || !hex(file.publicKeyHash, 32) || !hex(file.ciphertext, 1297)) {
    throw new Error("Choose a supported Candado Falcon-512 encrypted key file.");
  }
  return file as FalconKeyFile;
}

export function download(file: FalconKeyFile, name = "candado-falcon512.key.json") {
  const blob = new Blob([JSON.stringify(file, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function FalconKey() {
  const { falcon, setFalcon, run, busy } = useSession();
  const [mode, setMode] = useState<"generate" | "import">("generate");
  const [passphrase, setPassphrase] = useState("");
  const [file, setFile] = useState<File | null>(null);

  function submit() {
    const password = passphrase;
    setPassphrase("");
    void run(mode === "generate" ? "Generating and encrypting the Falcon key" : "Decrypting the saved Falcon key", async () => {
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (mode === "generate") {
        const key = await FalconKeypair.generate(wasmOptions);
        download(encryptFalconKey(key, password));
        setFalcon(key);
      } else {
        if (!file || file.size > 16_384) throw new Error("Choose the encrypted Candado key file you downloaded.");
        let keyFile: FalconKeyFile;
        try { keyFile = readKeyFile(await file.text()); } catch { throw new Error("Choose a supported Candado Falcon-512 encrypted key file."); }
        setFalcon(await decryptFalconKey(keyFile, password, wasmOptions));
        setFile(null);
      }
    });
  }

  return <>
    <Banner tone="warning" title="Keep your backup.">The key stays in this tab’s memory. Keep the encrypted file and its passphrase so you can load it again.</Banner>
    {falcon ? <>
      <KeyFingerprint label="Session key fingerprint" value={toHex(falcon.publicKeyHash)} scheme="Falcon-512" />
      <div className="app-actions"><Button variant="ghost" size="md" disabled={busy} onClick={() => setFalcon(null)}>Forget key</Button></div>
    </> : <>
      <div className="app-segment" role="group" aria-label="Falcon key source">
        <button type="button" aria-pressed={mode === "generate"} onClick={() => { setMode("generate"); setFile(null); setPassphrase(""); }}>Generate</button>
        <button type="button" aria-pressed={mode === "import"} onClick={() => { setMode("import"); setPassphrase(""); }}>Import backup</button>
      </div>
      <form className="app-form" onSubmit={event => { event.preventDefault(); submit(); }}>
        {mode === "import" && <label className="cd-field cd-label">Encrypted key file<input type="file" accept=".json,application/json" required onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>}
        <label className="cd-field cd-label">Passphrase
          <input className="app-input" type="password" autoComplete={mode === "generate" ? "new-password" : "current-password"} required minLength={mode === "generate" ? 8 : undefined}
            value={passphrase} onChange={event => setPassphrase(event.target.value)} placeholder={mode === "generate" ? "At least 8 characters" : "Enter the file’s passphrase"} />
        </label>
        <div className="app-actions"><Button type="submit" icon="key" disabled={busy || !passphrase || (mode === "generate" ? passphrase.length < 8 : !file)}>
          {mode === "generate" ? "Generate and download" : "Import encrypted key"}
        </Button></div>
      </form>
    </>}
  </>;
}

function VaultSetup() {
  const { ctx, vault, address, falcon, run, busy, vaultLoading, vaultError, selectVault, refreshVault } = useSession();
  const [create, setCreate] = useState<SentTx>();
  const [activate, setActivate] = useState<SentTx>();
  const defaultAddress = ctx ? vaultAddress(ctx.wallet.publicKey) : null;
  const owner = !!ctx && !!vault && vault.owner.equals(ctx.wallet.publicKey);
  const canCreate = !!defaultAddress && !!address?.equals(defaultAddress);

  function setup() {
    if (!ctx || !address || !falcon) return;
    void run("Checking vault state", async progress => {
      let current = await fetchVault(ctx.connection, address);
      try {
        if (!current) {
          if (!canCreate) throw new Error("Use the connected wallet’s vault address to create a new vault.");
          progress("Approve vault creation in your wallet");
          setCreate(await sendTx(ctx.connection, ctx.wallet, createVaultIx({
            owner: ctx.wallet.publicKey, vault: address, vaultId: 1, falconPublicKey: falcon.publicKey,
            recoveryDelaySecs: MIN_DEMO_RECOVERY_DELAY_SECS, demo: true, label: "Candado demo",
          })));
          selectVault(address.toBase58());
          current = await fetchVault(ctx.connection, address);
        }
        if (!current) throw new Error("The RPC has not indexed the new vault. Refresh to continue activation.");
        if (!current.owner.equals(ctx.wallet.publicKey)) throw new Error("Connect the owner wallet to activate this vault.");
        if (!matchesVault(current, falcon)) throw new Error("Import the Falcon backup that matches this vault’s fingerprint.");
        if (current.status === "Pending") {
          progress("Approve Falcon activation in your wallet");
          setActivate(await runFalconAction(ctx, activateVaultSpec({ owner: ctx.wallet.publicKey, vault: address }), falcon));
        }
      } finally {
        refreshVault();
      }
    });
  }

  const canSetUp = vault ? owner && matchesVault(vault, falcon) : canCreate;
  return <>
    {vault && <KeyFingerprint label="Vault address" value={vault.address.toBase58()} />}
    {vault?.status === "Active" ? <Link className="cd-link cd-body-sm" href={appPath("vault", vault.address.toBase58())}>View vault <Icon name="external" size={13} /></Link> : <>
      <p className="cd-body-sm cd-muted cd-flush">{vault ? "Approve one transaction to activate your vault with the Falcon key." : "Approve two transactions to create and activate a vault with a 60-second demo recovery delay."}</p>
      {vaultLoading && <p className="cd-body-sm cd-muted cd-flush" role="status">Checking the vault on devnet…</p>}
      {vaultError && <Banner tone="warning">{vaultError} <button type="button" className="app-text-btn" onClick={refreshVault}>Refresh vault</button></Banner>}
      {!ctx ? <WalletNeeded>A wallet approves both steps.</WalletNeeded> : <>
        {vault && !owner && <Banner tone="warning">The connected wallet differs from this vault’s owner.</Banner>}
        {vault && owner && falcon && !matchesVault(vault, falcon) && <Banner tone="warning">Import the Falcon backup that matches this vault’s fingerprint.</Banner>}
        {!vault && !canCreate && <Button variant="secondary" size="md" onClick={() => selectVault("")}>Use my wallet’s vault address</Button>}
        {falcon && <div className="app-actions"><Button icon="shield" disabled={busy || vaultLoading || !!vaultError || !canSetUp} onClick={setup}>
          {vault ? "Activate vault" : "Create and activate vault"}
        </Button></div>}
      </>}
    </>}
    {create && <Receipt title="Vault created" receipt={create} />}
    {activate && <><SignatureCheck title="Vault activation" cu={activate.computeUnits} rows={[
      { scheme: "Ed25519", detail: "Vault owner", state: "verified" },
      { scheme: "Falcon-512", detail: "Proof of possession checked onchain", state: "verified" },
    ]} /><Receipt title="Vault activated" receipt={activate} /></>}
  </>;
}

const kinds = {
  "upgrade authority": AuthorityKind.ProgramUpgrade,
  "mint authority": AuthorityKind.MintAuthority,
  "freeze authority": AuthorityKind.FreezeAuthority,
};
const kindFor = (role: string) => Object.hasOwn(kinds, role) ? kinds[role as keyof typeof kinds] : undefined;

function LockAuthority() {
  const { ctx, vault, falcon, busy, run, scan, selected, selectAuthority, refreshVault, setRecentLock } = useSession();
  const [locked, setLocked] = useState<{ asset: string; role: string; tx: SentTx }>();
  const owned = !!ctx && !!selected && ctx.wallet.publicKey.toBase58() === selected.authority;
  const vaultReady = vault?.status === "Active" && !!ctx && vault.owner.equals(ctx.wallet.publicKey) && matchesVault(vault, falcon);
  const receipt = locked && selected && locked.asset === selected.asset && locked.role === selected.role ? locked.tx : undefined;
  const isLocked = selected?.status === "quantum-locked";

  function lock() {
    if (!selected || !vault || !ctx || !vaultReady) return;
    const kind = kindFor(selected.role);
    if (kind === undefined) return;
    void run("Checking who holds this authority", async progress => {
      const appVault = await fetchVault(ctx.connection, vault.address);
      if (appVault?.status !== "Active" || !appVault.owner.equals(ctx.wallet.publicKey) || !matchesVault(appVault, falcon)) {
        throw new Error("The vault needs its current owner and matching Falcon key.");
      }
      const asset = new PublicKey(selected.asset);
      const live = await readAuthority(ctx, asset, kind);
      if (live.authority !== ctx.wallet.publicKey.toBase58()) throw new Error("The wallet must be the current authority. Scan the asset again if it changed.");
      progress("Approve the authority transfer and registration");
      const tx = kind === AuthorityKind.ProgramUpgrade
        ? await lockProgram(ctx, { vault: vault.address, program: asset })
        : await lockMint(ctx, { vault: vault.address, mint: asset, kind, tokenProgram: live.tokenProgram });
      setLocked({ asset: selected.asset, role: selected.role, tx });
      setRecentLock(asset.toBase58());
      refreshVault();
      progress("Re-scanning the confirmed authority");
      const report = await scan(asset.toBase58(), "devnet", vault.address.toBase58());
      if (!report) throw new Error("The lock was confirmed. Return to Scan to retry the live scan.");
      selectAuthority(report.items.find(item => item.role === selected.role) ?? null);
    });
  }

  return <>
    <CheckStep index={3} state={receipt || isLocked ? "done" : falcon && vault?.status === "Active" ? "now" : undefined} title={selected ? "Move the " + selected.role : "Move the authority"}>
      <p className="cd-body-sm cd-muted cd-flush">{isLocked ? "The vault signer holds this authority on devnet."
        : selected ? "The current authority approves SetAuthority from its wallet to the vault signer." : "Choose a devnet program or mint in the summary."}</p>
      {!!selected && canLock(selected) && <>
        {owned && vaultReady ? <div className="app-actions"><Button icon="lock" disabled={busy} onClick={lock}>Lock this authority</Button></div>
          : !owned ? <p className="cd-body-sm cd-muted cd-flush">Connect the wallet that holds this authority.</p>
            : vault?.status === "Active" && falcon && <p className="cd-body-sm cd-muted cd-flush">Use the vault’s owner wallet and its matching Falcon key.</p>}
        <details className="app-review"><summary>Review transaction</summary><p className="cd-body-sm cd-muted cd-flush">The transaction moves and registers the authority together. Devnet rolls back the transfer if registration fails.</p></details>
      </>}
    </CheckStep>
    <CheckStep index={4} state={isLocked ? "done" : receipt ? "now" : undefined} title="Register and re-scan">
      <p className="cd-body-sm cd-muted cd-flush">{isLocked ? "A fresh read confirms the new authority." : "Candado verifies the move against the live authority."}</p>
      {receipt && <Receipt title="Authority moved and registered" receipt={receipt} />}
      {isLocked && <div className="app-actions"><Link className="cd-link" href={appPath("scan")}>Review scan</Link><Link className="cd-link" href={appPath("use", vault?.address.toBase58())}>Use both keys <Icon name="arrowRight" size={13} /></Link></div>}
    </CheckStep>
  </>;
}

function LockSummary({ target }: { target: string }) {
  const { ctx, vault, busy, run, scan, selected, selectAuthority, address } = useSession();
  const [input, setInput] = useState(target);
  const [found, setFound] = useState<Awaited<ReturnType<typeof scan>>>(null);
  useEffect(() => { if (target) setInput(target); }, [target]);
  const choices = found?.items.filter(canLock) ?? [];
  const signer = address ? vaultSignerAddress(address).toBase58() : "";
  function inspect() {
    const value = input.trim();
    void run("Checking the devnet authority", async () => {
      if (!isValidAddress(value)) throw new Error("Enter a valid devnet program or mint address.");
      const report = await scan(value, "devnet");
      if (!report) throw new Error("The scan could not read this address. Check Scan for the RPC response.");
      setFound(report);
      const item = report.items.find(canLock) ?? report.items[0];
      selectAuthority(item ?? null);
      if (item) navigate("lock", item.asset);
    });
  }

  return <section className="cd-panel">
    <h2 className="cd-title cd-flush">Summary</h2>
    <form className="app-form" onSubmit={event => { event.preventDefault(); inspect(); }}>
      <label className="cd-field cd-label">Devnet program or mint<input className="app-input cd-mono" value={input} onChange={event => setInput(event.target.value)}
        placeholder="Paste a devnet address" autoComplete="off" spellCheck={false} required /></label>
      <div className="app-actions"><Button type="submit" variant="secondary" size="md" disabled={busy} icon="scan">Find authority</Button></div>
    </form>
    {choices.length > 1 && choices.some(item => item.asset === selected?.asset) && <div className="app-actions">{choices.map(item =>
      <Button key={item.asset + item.role} size="md" variant="secondary" aria-pressed={selected?.role === item.role} onClick={() => selectAuthority(item)}>{titleCase(item.role)}</Button>)}</div>}
    {selected ? <>
      <h3 className="cd-title cd-flush">{titleCase(selected.role)}</h3>
      <KeyFingerprint label={selected.assetKind === "program" ? "Program address" : "Mint address"} value={selected.asset} />
      {selected.authority && <KeyFingerprint label="Current authority" value={selected.authority} />}
      {signer && canLock(selected) && <KeyFingerprint label="New authority" value={signer} />}
      <dl className="cd-kv"><dt>Recovery delay</dt><dd>{vault ? vault.recoveryDelaySecs.toString() + " s" + (vault.demo ? " (demo)" : "") : "60 s (demo vault)"}</dd>
        <dt>Network</dt><dd>devnet</dd></dl>
      <div className="app-panel-heading"><StatusBadge status={statusFor(selected)} label={selected.label} />
        {canLock(selected) && <><Icon name="arrowRight" className="cd-muted" /><StatusBadge status="locked" label="After lock" /></>}</div>
    </> : <p className="cd-body-sm cd-muted cd-flush">{ctx ? "Choose an authority from Scan or create an owned demo asset below." : "Connect a wallet to see the destination vault signer."}</p>}
  </section>;
}

function DemoAssets() {
  const { ctx, busy, run, scan, selectAuthority, demoBeacon, setDemoBeacon, demoMint, setDemoMint } = useSession();
  const beaconDraft = useRef<{ program: Keypair; buffer: BufferDraft } | null>(null);
  const mintDraft = useRef<{ mint: Keypair; owner: PublicKey } | null>(null);

  async function inspectDemo(address: string) {
    const report = await scan(address, "devnet");
    if (!report) throw new Error("The demo asset is onchain. Scan its address to continue.");
    selectAuthority(report.items.find(canLock) ?? report.items[0] ?? null);
    navigate("lock", address);
  }

  function beacon() {
    if (!ctx) return;
    const owner = ctx.wallet.publicKey;
    if (!beaconDraft.current?.buffer.owner.equals(owner)) beaconDraft.current = { program: Keypair.generate(), buffer: newBufferDraft(owner) };
    const { program, buffer } = beaconDraft.current;
    void run("Preparing a wallet-owned beacon", async progress => {
      const address = await deployBeacon(ctx, program, buffer, progress);
      setDemoBeacon(address.toBase58());
      beaconDraft.current = null;
      progress("Scanning beacon v1");
      await inspectDemo(address.toBase58());
    });
  }

  function mint() {
    if (!ctx) return;
    const owner = ctx.wallet.publicKey;
    if (!mintDraft.current?.owner.equals(owner)) mintDraft.current = { owner, mint: Keypair.generate() };
    const draft = mintDraft.current;
    void run("Creating a wallet-owned test mint", async progress => {
      const address = await createDemoMint(ctx, draft.mint);
      setDemoMint(address.toBase58());
      mintDraft.current = null;
      progress("Scanning the test mint");
      await inspectDemo(address.toBase58());
    });
  }

  return <section className="cd-panel">
    <h2 className="cd-title cd-flush">Demo assets</h2>
    <p className="cd-body-sm cd-muted cd-flush">Create a beacon and a test mint under your wallet. Have about 0.2 devnet SOL for rent and transaction fees.</p>
    <a className="cd-link cd-body-sm" target="_blank" rel="noreferrer" href="https://faucet.solana.com/">Get devnet SOL <span aria-hidden="true">↗</span></a>
    <div className="app-actions">
      <Button variant="secondary" size="md" icon="lattice" disabled={busy || !ctx} onClick={beacon}>Deploy demo beacon</Button>
      <Button variant="secondary" size="md" icon="coins" disabled={busy || !ctx} onClick={mint}>Create test mint</Button>
    </div>
    {demoBeacon && <div className="app-asset-line"><KeyFingerprint label="Demo beacon" value={demoBeacon} /><Button variant="ghost" size="md" disabled={busy} onClick={() => void run("Scanning the demo beacon", () => inspectDemo(demoBeacon))}>Select beacon</Button></div>}
    {demoMint && <div className="app-asset-line"><KeyFingerprint label="Demo mint" value={demoMint} /><Button variant="ghost" size="md" disabled={busy} onClick={() => void run("Scanning the demo mint", () => inspectDemo(demoMint))}>Select test mint</Button></div>}
  </section>;
}

export function LockScreen({ target }: { target: string }) {
  const { falcon, vault } = useSession();
  const activated = vault?.status === "Active";
  return <div className="cd-cols app-workflow-cols">
    <section className="cd-panel" aria-label="Lock checklist"><ol className="cd-check">
      <CheckStep index={1} state={falcon ? "done" : "now"} title={falcon ? "Falcon key loaded" : "Generate or import a Falcon key"}><FalconKey /></CheckStep>
      <CheckStep index={2} state={activated ? "done" : falcon ? "now" : undefined} title={activated ? "Vault created and activated" : "Create and activate the vault"}><VaultSetup /></CheckStep>
      <LockAuthority />
    </ol></section>
    <div className="app-stack"><LockSummary target={target} /><Banner title="Devnet only · unaudited.">Candado complements Solana’s native recovery plan.</Banner><DemoAssets /></div>
  </div>;
}
