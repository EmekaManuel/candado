import { useState, type ReactNode } from "react";
import messageFormat from "../../docs/MESSAGE_FORMAT.md?url";
import scannerDocs from "../../docs/SCANNER.md?url";
import threatModel from "../../docs/THREAT_MODEL.md?url";
import credits from "../../CREDITS.md?url";
import { appPath, Link } from "./routing";
import { Icon, Kbd, Logo, ReadinessScore, SignatureCheck, StatusBadge, TxResult, type IconName } from "./ui";

const program = "https://explorer.solana.com/address/Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd?cluster=devnet";
const sampleVault = "52ipHxvaSJ5AuRFbCt7D9RaqyUxFcceNmuAEhxQ2BNsM";
const upgradeSignature = "3rNuZCL7rB9U2KcDwF8zQTY5DRdyyKuUERnRoYBD3AydtSd9dQ9DyQVyoD9gc8ipnYc7xNj3dn1oZMJ5RuhVLnJc";
const upgradeProof = "https://explorer.solana.com/tx/" + upgradeSignature + "?cluster=devnet";
const mintProof = "https://explorer.solana.com/tx/41DHS5m2Zs8DVqamFAQK53wTqbSnATSLbA62dY61S2frHWKKJ2aMZziJUyxfCPX2FKTo6CnC4M8nbfcQ4KE2ACDe?cluster=devnet";
const projectUrl = import.meta.env.VITE_PROJECT_REPO_URL?.trim().replace(/\/$/, "");
const github = projectUrl && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(projectUrl) ? projectUrl : undefined;

const npmUrl = "https://www.npmjs.com/package/@candado/sdk";
const nav = [["Product", "#problem"], ["How it works", "#how"], ["Security", "#security"], ["Developers", "#developers"], ["Docs", "#docs"]];
const proofRows = [
  { scheme: "Ed25519", detail: "Vault owner’s wallet", state: "verified" },
  { scheme: "Falcon-512", detail: "Checked by the Candado program", state: "verified" },
] as const;
const sdkCode = [
  '// npm i @candado/sdk',
  'import { lockProgram, upgradeProgram } from "@candado/sdk";',
  '',
  '// Move the authority and register it in an active vault.',
  'await lockProgram(ctx, { vault, program });',
  '',
  '// The buffer authority must be the vault signer.',
  'await upgradeProgram(ctx, { vault, program, buffer, falcon });',
].join("\n");
const faq = [
  ["Does Candado replace Solana’s recovery keys?", "Candado complements Solana’s plan. Solana’s planned native recovery program adds backup keys for user accounts. Candado protects the authorities that control protocols."],
  ["Why Falcon-512?", "The onchain verifier uses a 666-byte signature, small enough for a legacy Solana transaction. Candado verifies the signature in its program."],
  ["Do I need a new wallet?", "Keep using your Solana wallet. The app adds a Falcon key for signing and downloads an encrypted backup for later sessions."],
  ["What if I lose my Falcon key?", "The vault needs that key to act or recover. Keep the encrypted file and its passphrase. A production version would use a hardware or multi-party signer."],
  ["How does Candado overlap with Squads?", "Post-quantum member signatures could protect treasuries already held by Squads. Candado lets a protocol add a Falcon check to its existing single-key upgrade or mint authority without setting up a multisig. A Squads vault could supply the owner approval through a program invocation. That composition is a design option awaiting integration tests."],
  ["Can I use it with real funds?", "Candado runs on devnet. The program and its Falcon verifier are unaudited."],
];

function ActionLink({ href, children, icon, variant = "primary", size = "lg", kbd }: { href: string; children: ReactNode; icon?: IconName; variant?: "primary" | "secondary"; size?: "md" | "lg"; kbd?: string }) {
  return <Link href={href} className={"cd-btn cd-btn-" + variant + " cd-btn-" + size + " site-btn"}>
    {icon && <Icon name={icon} size={15} />}{children}{kbd && <Kbd>{kbd}</Kbd>}
  </Link>;
}

function SiteHeader() {
  return <header className="cd-site-head"><div className="cd-site-in">
    <Link href="/" className="app-brand" aria-label="Candado home"><Logo /></Link>
    <nav className="cd-site-links" aria-label="Main">{nav.map(([name, href]) => <a key={href} href={href}>{name}</a>)}</nav>
    <div className="cd-row cd-site-actions"><ActionLink href="#developers" size="md" variant="secondary" icon="code">Get the SDK</ActionLink>
      <ActionLink href={appPath("scan")} size="md">Launch app</ActionLink></div>
  </div></header>;
}

function SiteFooter() {
  const columns = [
    ["Product", [["Scan", appPath("scan")], ["Lock", appPath("lock")], ["Use", appPath("use")], ["Recover", appPath("recover")]]],
    ["Developers", [["Docs", "#docs"], ["TypeScript SDK (npm)", npmUrl], ["CLI", "#cli"], ["Message format", messageFormat], ["Program on devnet", program]]],
    ["Security", [["Threat model", threatModel], ["Cryptography", "#security"], ["Audit status", "#faq"]]],
    ["Project", [...(github ? [["GitHub repository", github], ["Releases", github + "/releases"]] : []), ["Quantum Solana hackathon", "#product"], ["Credits", credits]]],
  ] as const;
  return <footer className="cd-site-foot">
    <div className="cd-site-in cd-foot-grid">
      <div className="cd-foot-brand"><Link href="/" className="app-brand" aria-label="Candado home"><Logo /></Link>
        <p className="cd-body-sm cd-muted cd-flush">A quantum padlock for the keys that control Solana protocols.</p>
        <span className="cd-net"><i />Devnet program live</span>
        {github && <a className="cd-foot-gh" href={github} target="_blank" rel="noreferrer"><Icon name="github" />Star on GitHub<Icon name="arrowRight" size={14} /></a>}
      </div>
      {columns.map(([title, links]) => <div className="cd-foot-col" key={title}><span className="cd-eyebrow">{title}</span>
        {links.map(([name, href]) => <Link key={name} href={href}>{name}</Link>)}</div>)}
    </div>
    <div className="cd-site-in cd-foot-base"><span>© 2026 Candado. MIT licensed.</span><span>Devnet only. Unaudited. Falcon-512 verification by Blueshift’s solana_falcon512. <a className="cd-link" href={credits}>Cryptography credits</a></span></div>
  </footer>;
}

function Section({ id, children }: { id: string; children: ReactNode }) {
  return <section id={id}><div className="cd-site-in">{children}</div></section>;
}

function SectionHead({ label, title, emphasis, lead }: { label: string; title: string; emphasis?: string; lead?: string }) {
  return <div className="cd-sec-head">
    <span className="cd-eyebrow">{label}</span>
    <h2 className="cd-h2">{title}{emphasis && <> <em>{emphasis}</em></>}</h2>
    {lead && <p className="cd-lead site-section-lead">{lead}</p>}
  </div>;
}

function CodeBlock({ filename, code }: { filename: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return <div className="cd-code">
    <div className="cd-code-head"><span className="cd-mono">{filename}</span><button className="cd-iconbtn" type="button" aria-label={copied ? "Code copied" : "Copy code"} onClick={() => void navigator.clipboard.writeText(code).then(() => { setCopied(true); setFailed(false); }, () => setFailed(true))}><Icon name={copied ? "check" : "copy"} size={14} /></button></div>
    <pre tabIndex={failed ? 0 : undefined}><code>{code.split("\n").map((line, i) =>
      <span className={line.startsWith("//") ? "c" : line.startsWith("import") || line.startsWith("await") ? "k" : undefined} key={i}>{line}{"\n"}</span>)}</code></pre>
    {failed && <p className="cd-body-sm cd-muted site-source">Select the sample to copy it.</p>}
  </div>;
}

const bullets = (items: string[]) => <ul className="cd-bullets">{items.map(item => <li key={item}><Icon name="check" />{item}</li>)}</ul>;

export default function Landing() {
  return <div className="cd-lp">
    <SiteHeader />
    <main>
    <section className="cd-hero" id="product">
      <div className="cd-hero-grid" />
      <div className="cd-site-in cd-hero-in">
        <a className="cd-pill" href="#roadmap"><b>New</b>Built for the Quantum Solana hackathon<Icon name="arrowRight" size={13} /></a>
        <h1 className="cd-h1">Quantum-proof the keys<br /><em>that control Solana.</em></h1>
        <p className="cd-lead">Candado adds a Falcon-512 second lock to program upgrade authorities, mint authorities and treasuries. Each protected action needs your wallet and a post-quantum signature, verified onchain.</p>
        <div className="cd-hero-cta"><ActionLink href={appPath("scan")} icon="search" kbd="⌘K">Scan a program</ActionLink><ActionLink href="#threats" variant="secondary">Read the threat model</ActionLink></div>
        <div className="cd-hero-note">{["Live on devnet", "MIT licensed", "Works with your current wallet"].map(label => <span key={label}><Icon name="check" size={14} />{label}</span>)}</div>
        <div className="cd-window">
          <div className="cd-window-bar"><i /><i /><i /><span>Devnet demo · candado / scan</span></div>
          <div className="cd-window-body">
            <div className="app-stack">
              <ReadinessScore score={100} summary="The demo beacon’s upgrade authority is held by an active Candado vault." />
              <div className="cd-list">{["Upgrade authority", "Mint authority"].map(authority =>
                <div key={authority} className="cd-arow"><span className="cd-tile cd-tone-locked"><Icon name="lock" /></span>
                  <div className="cd-arow-main"><div className="cd-arow-title">{authority}</div><div className="cd-body-sm cd-muted">Ed25519 + Falcon-512</div></div><StatusBadge status="locked" /></div>)}</div>
              <Link className="cd-link cd-body-sm" href={appPath("vault", sampleVault)}>Inspect the beacon demo vault <Icon name="external" size={13} /></Link>
            </div>
            <div className="app-stack">
              <SignatureCheck title="Upgrade beacon to v2" cu={332404} rows={[...proofRows]} />
              <TxResult title="Beacon upgraded to v2" detail="Both signatures verified on devnet." signature={upgradeSignature} href={upgradeProof} />
              <TxResult ok={false} title="Upgrade without Falcon" detail="BadFalconSignature · Devnet simulation" />
            </div>
          </div>
        </div>
      </div>
    </section>
    <div className="cd-site-in site-built"><div className="cd-strip">{["Falcon-512 (FN-DSA)", "solana_falcon512", "PQClean", "Anchor", "Solana devnet"].map(item => <span key={item}><Icon name="lattice" size={13} />{item}</span>)}</div></div>
    <Section id="problem">
      <SectionHead label="01 / The gap" title="Solana’s plan protects your wallet." emphasis="Who protects the keys that control everyone’s?" lead="A single Ed25519 authority can change a protocol for every user. A sufficiently capable quantum computer could derive its private key from the public key." />
      <div className="cd-bento">{([
        ["upload", "Upgrade authorities", "One key can replace a program’s code and change how it handles every account it controls."],
        ["coins", "Mint authorities", "One key can create new token supply."],
        ["lattice", "Treasuries", "One key can move the reserves a protocol holds."],
      ] as const).map(([icon, label, detail]) => <div key={label}>
        <div className="app-panel-heading"><span className="cd-tile cd-tone-exposed"><Icon name={icon} /></span><StatusBadge status="exposed" label="Single-key example" /></div>
        <h3 className="cd-h3">{label}</h3><p className="cd-muted cd-flush">{detail}</p>
      </div>)}</div>
    </Section>
    <Section id="how">
      <SectionHead label="02 / How it works" title="Four steps." emphasis="Keep your wallet and your user accounts." />
      <div className="cd-steps4">{[
        ["Scan", "Paste a program, mint or wallet. See how its authorities are protected.", <div className="site-mini-stack"><StatusBadge status="exposed" /><StatusBadge status="partial" /><StatusBadge status="immutable" /></div>],
        ["Lock", "Activate a Falcon vault and move a devnet authority into it.", <Logo size={56} wordmark={false} />],
        ["Use", "Upgrade, mint or transfer with your wallet and your Falcon key.", <div className="site-mini-stack">{["Ed25519", "Falcon-512"].map(scheme => <span key={scheme} className="cd-row cd-mono"><span className="cd-tl-dot cd-tone-locked"><Icon name="check" size={12} /></span>{scheme}</span>)}</div>],
        ["Recover", "Start a new owner assignment with your Falcon key and wait out the public delay.", <span className="site-mini-timer cd-mono">00:42</span>],
      ].map(([title, detail, art], i) => <div key={String(title)} className="cd-step4"><div className="cd-step4-art">{art}</div><span className="cd-eyebrow">0{i + 1}</span><h3 className="cd-h3">{title}</h3><p className="cd-body-sm cd-muted cd-flush">{detail}</p></div>)}</div>
    </Section>
    <Section id="security"><div className="cd-split">
      <div><SectionHead label="03 / Two locks" title="Two signatures." emphasis="One uses post-quantum cryptography." />
        {bullets(["Your Ed25519 wallet still signs the transaction.", "Blueshift’s verifier checks Falcon-512 onchain. The browser signs with the Falcon reference implementation compiled to WebAssembly. Rust cross-checks use PQClean.", "Candado applies an established two-signature pattern to Solana’s upgradeable loader. Its vault signer invokes the loader after both approvals, and Falcon can start a delayed recovery on its own.", "The Falcon message binds the cluster domain, program, vault, action, nonce, expiry and covered accounts."])}</div>
      <div className="app-stack"><SignatureCheck title="Mint 1,000 test tokens" cu={333612} rows={[...proofRows]} /><a href={mintProof} target="_blank" rel="noreferrer" className="cd-link cd-body-sm">Inspect the mint receipt <Icon name="external" size={13} /></a>
        <SignatureCheck title="Changed destination account" rows={[proofRows[0], { scheme: "Falcon-512", detail: "Changing a signed account invalidates the signature.", state: "failed" }]} /></div>
    </div></Section>
    <Section id="specs">
      <SectionHead label="04 / Under the hood" title="Post-quantum verification," emphasis="onchain on devnet." />
      <div className="cd-specs">{[
        ["332,404", "compute units in the recorded beacon upgrade"], ["666 B", "Falcon-512 signature"],
        ["157 B", "signed action message"], ["2", "signatures required for an upgrade"],
      ].map(([figure, text]) => <div key={text}><span className="v">{figure}</span><span className="cd-body-sm cd-muted">{text}</span></div>)}</div>
      <p className="cd-body-sm cd-muted site-source"><a className="cd-link" href={upgradeProof}>Devnet upgrade receipt</a> · <a className="cd-link" href={messageFormat}>Message format</a></p>
    </Section>
    <Section id="roadmap">
      <SectionHead label="05 / Timing" title="Protocol keys need protection now." emphasis="Solana is working on network-wide readiness." lead="Solana’s post-quantum plan sets targets for user accounts and consensus. Candado brings a second signature to protocol authorities on devnet." />
      <div className="cd-road">{[
        ["Transaction v1", "Larger payloads", "SIMD-0385 proposes up to 4,096-byte transactions."],
        ["Now", "Candado", "Dual signatures for protocol authorities on devnet."],
        ["Q1 2027", "Recovery-key program", "Planned native backup keys for user accounts."],
        ["31 Mar 2027", "Asset security target", "Target for post-quantum asset protection."],
        ["End 2027", "Quantumglow", "Target for post-quantum consensus."],
      ].map(([date, title, text]) => <div key={date} className={date === "Now" ? "now" : undefined}><span className="cd-eyebrow">{date}</span><h3 className="cd-h3">{title}</h3><p className="cd-body-sm cd-muted cd-flush">{text}</p></div>)}</div>
      <p className="cd-body-sm cd-muted site-source">Targets from the Solana Foundation’s post-quantum plan, December 2026. <a className="cd-link" href="https://github.com/solana-foundation/solana-improvement-documents/pull/385">Transaction v1 proposal</a></p>
    </Section>
    <Section id="threats">
      <SectionHead label="06 / Threat model" title="What control does each key grant?" emphasis="The program checks the difference." />
      <div className="site-table"><table className="cd-table">
        <thead><tr><th scope="col">Attacker has</th><th scope="col">Outcome</th><th scope="col">Result</th></tr></thead>
        <tbody>{([
          ["The Ed25519 key", "Protected actions require Falcon-512. The owner key can cancel a pending recovery.", "locked", "Actions blocked"],
          ["The Falcon key", "Can start a public recovery. The owner can cancel before the delay ends.", "partial", "Delayed"],
          ["An old signature", "Nonce, expiry, cluster, program and vault are bound to the signed message.", "locked", "Replay blocked"],
          ["Both keys", "Can approve the vault’s protected actions.", "exposed", "Full control"],
        ] as const).map(([capability, outcome, status, label]) => <tr key={capability}><td>{capability}</td><td className="cd-muted">{outcome}</td><td><StatusBadge status={status} label={label} /></td></tr>)}</tbody>
      </table></div>
      <p className="cd-body-sm cd-muted site-source"><a className="cd-link" href={threatModel}>Read the full threat model <Icon name="external" size={13} /></a></p>
    </Section>
    <Section id="developers"><div className="cd-split">
      <CodeBlock filename="lock.ts" code={sdkCode} />
      <div><SectionHead label="07 / Developers" title="Lock a program" emphasis="in a few lines." />
        {bullets(["TypeScript SDK for Node and browsers", "CLI commands for scan, lock, upgrade and recover", "Byte-for-byte message specification and test vectors", "MIT-licensed Anchor program deployed to devnet"])}
        <div className="site-links" id="docs"><a className="cd-btn cd-btn-primary cd-btn-lg site-btn" href={npmUrl} target="_blank" rel="noreferrer"><Icon name="code" size={15} />Install from npm<Icon name="external" size={13} /></a><ActionLink href={scannerDocs} variant="secondary">Read scanner docs</ActionLink><a className="cd-link cd-body-sm" href={messageFormat}>Message format <Icon name="external" size={13} /></a>{github && <ActionLink href={github} variant="secondary" icon="github">View on GitHub</ActionLink>}</div>
        <p className="cd-body-sm cd-muted site-source"><code>npm i @candado/sdk</code></p>
        <p id="cli" className="cd-body-sm cd-muted site-source">For the CLI, from the repository, build with <code>pnpm build</code> and run <code>node cli/dist/index.js --help</code>.</p>
      </div>
    </div></Section>
    <Section id="faq"><SectionHead label="08 / FAQ" title="Questions, answered plainly." />
      <div className="cd-faq">{faq.map(([question, answer], i) => <details key={question} open={i === 0}><summary>{question}</summary><p>{answer}</p></details>)}</div>
    </Section>
    <section className="site-closing"><div className="cd-site-in"><div className="cd-cta">
      <div className="cd-hero-grid" /><div className="site-cta-content">
        <Logo size={48} wordmark={false} /><h2 className="cd-h2">Lock the keys that matter most.</h2>
        <p className="cd-lead site-section-lead">See who controls an address, then try the full vault flow on devnet.</p>
        <div className="cd-hero-cta"><ActionLink href={appPath("scan")} icon="search" kbd="⌘K">Scan a program</ActionLink>{github && <ActionLink href={github} variant="secondary" icon="github">View on GitHub</ActionLink>}</div>
      </div>
    </div></div></section>
    </main><SiteFooter />
  </div>;
}
