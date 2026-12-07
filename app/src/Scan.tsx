import { useState } from "react";
import type { AuthorityItem, Cluster, ScanReport } from "@candado/sdk/scan";
import { navigate, useSession } from "./session";
import { PUBLIC_BEACON } from "./chain";
import { Banner, Button, Icon, KeyFingerprint, ReadinessScore, StatusBadge, StatusTile, cx, short, type Status } from "./ui";

const status: Record<AuthorityItem["status"], Status> = {
  "quantum-exposed": "exposed", "quantum-locked": "locked", "partly-exposed": "partial", immutable: "immutable", unknown: "unknown",
};
export const statusFor = (item: AuthorityItem) => status[item.status];
export const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const canLock = (item: AuthorityItem) =>
  item.status === "quantum-exposed" && item.controller.kind === "ed25519" && ["upgrade authority", "mint authority", "freeze authority"].includes(item.role);

export function AuthorityCard({ item, children }: { item: AuthorityItem; children?: React.ReactNode }) {
  const controller = item.controller;
  return <article className="cd-panel cd-acard">
    <div className="cd-acard-head"><StatusTile status={statusFor(item)} /><h2 className="cd-title cd-flush cd-grow">{titleCase(item.role)}</h2><StatusBadge status={statusFor(item)} label={item.label} /></div>
    <KeyFingerprint value={item.asset} label={item.assetKind === "program" ? "Program address" : "Mint address"} />
    {item.authority && <KeyFingerprint value={item.authority} label="Current authority" scheme={controller.kind === "ed25519" ? "Ed25519" : undefined} />}
    {item.reasons.map(reason => <p key={reason} className="cd-body cd-flush">{reason}</p>)}
    {controller.kind === "squads-v4" && <div className="cd-field">
      <h3 className="cd-label cd-flush">Squads multisig · {controller.threshold} of {controller.members.length} approvals</h3>
      {controller.members.map(member => <div key={member.key} className="app-member">
        <KeyFingerprint value={member.key} label="Multisig member" inline /><span className="cd-body-sm cd-muted">{member.permissions.join(", ") || "Read only"}</span>
      </div>)}
    </div>}
    <div className="cd-acard-foot"><p className="cd-next cd-flush"><Icon name="arrowRight" />{item.next}</p>{children}</div>
  </article>;
}

function AuthorityRow({ item, cluster, showAsset, recentlyLocked }: { item: AuthorityItem; cluster: Cluster; showAsset: boolean; recentlyLocked: boolean }) {
  const { selectAuthority, selectVault } = useSession();
  const [expanded, setExpanded] = useState(false);
  const controller = item.controller;
  const canMove = cluster === "devnet" && canLock(item);
  return <div className="app-authority-item">
    <div className={cx("cd-arow", recentlyLocked && "authority-locked")}>
      <button type="button" className="app-authority-summary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <StatusTile status={statusFor(item)} />
        <span className="cd-arow-main">
          <span className="cd-arow-title">{titleCase(item.role)}{showAsset && <span className="cd-muted"> · {short(item.asset, 4)}</span>}</span>
          <span className="cd-body-sm cd-muted app-authority-reason">{item.reasons[0] ?? titleCase(item.can)}</span>
        </span>
        {item.authority && <code className="cd-mono cd-muted cd-arow-addr" title={item.authority}>{short(item.authority, 4)}</code>}
        <StatusBadge status={statusFor(item)} label={item.label} /><Icon name="chevronRight" className={cx("cd-arow-chev", expanded && "app-expanded")} />
      </button>
      {canMove && <Button variant="secondary" size="md" icon="lock" onClick={() => { selectAuthority(item); navigate("lock", item.asset); }}>Lock</Button>}
    </div>
    {expanded && <div className="app-authority-detail">
      <AuthorityCard item={item}>
        {cluster === "devnet" && controller.kind === "candado" && <Button size="md" variant="secondary" onClick={() => { selectVault(controller.vault); navigate("vault", controller.vault); }}>Open vault</Button>}
      </AuthorityCard>
    </div>}
  </div>;
}

interface ScanProps {
  value: string;
  setValue: (value: string) => void;
  cluster: Cluster;
  setCluster: (cluster: Cluster) => void;
  report: ScanReport | null;
  loading: boolean;
  error: string;
}

export function ScanScreen({ value, setValue, cluster, setCluster, report, loading, error }: ScanProps) {
  const { scan, recentLock, demoBeacon } = useSession();
  const recentlyLocked = (item: AuthorityItem) => recentLock === item.asset && item.status === "quantum-locked";
  return <>
    <form className="app-scan-form" onSubmit={event => { event.preventDefault(); void scan(value, cluster); }}>
      <div className={cx("cd-cmd", !!error && "cd-cmd-error")}>
        <Icon name="search" className="cd-muted" size={18} />
        <label htmlFor="scan-address" className="cd-sr">Program, mint or wallet address</label>
        <input id="scan-address" className="cd-mono" value={value} onChange={event => setValue(event.target.value)}
          autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="Paste a Solana address" aria-invalid={!!error} aria-describedby={error ? "scan-error" : undefined} />
        <Button type="submit" size="md" loading={loading} kbd="↵">{loading ? "Scanning" : "Scan"}</Button>
      </div>
      <div className="app-scan-tools">
        <div className="app-segment" role="group" aria-label="Scan network">
          <button type="button" aria-pressed={cluster === "devnet"} onClick={() => setCluster("devnet")}>Devnet</button>
          <button type="button" aria-pressed={cluster === "mainnet"} onClick={() => setCluster("mainnet")}>Mainnet</button>
        </div>
        <Button variant="secondary" size="md" icon="lattice" disabled={loading} onClick={() => void scan(demoBeacon || PUBLIC_BEACON, "devnet")}>Try the demo program</Button>
      </div>
      {error && <p id="scan-error" role="alert" className="cd-error cd-flush"><Icon name="alert" />{error}</p>}
    </form>
    <div className="app-scan-grid" aria-busy={loading}>
      <ReadinessScore score={report?.score ?? null} summary={report?.summary ?? "Scan an address to see how its authorities are protected."} animate={report?.items.some(recentlyLocked)} />
      <section className="cd-list" aria-label="Authorities">
        <div className="cd-list-head"><h2 className="cd-label cd-flush">{report ? report.items.length + (report.items.length === 1 ? " authority" : " authorities") : "Authorities"}</h2><span className="cd-eyebrow">Read-only · {cluster}</span></div>
        {report ? <>
          <div className="app-scan-target"><span className="cd-body-sm">{report.title}</span><KeyFingerprint value={report.address} label="Scanned address" inline /></div>
          {report.items.map(item => <AuthorityRow key={item.asset + item.role} item={item} cluster={report.cluster} showAsset={report.kind === "wallet"} recentlyLocked={recentlyLocked(item)} />)}
          {report.items.length === 0 && <p className="app-list-empty cd-muted cd-flush">No authorities were found for this address.</p>}
        </> : <div className="app-list-empty cd-muted"><Icon name="scan" size={22} /><p className="cd-flush">{loading ? "Reading accounts from " + cluster + "…" : "Paste a program, mint or wallet to see who controls it."}</p></div>}
      </section>
    </div>
    {report?.notes.map(note => <Banner key={note}>{note}</Banner>)}
    {report?.limits.map(limit => <Banner tone="warning" key={limit} title="Scan limit.">{limit}</Banner>)}
    <Banner title="Read-only.">Scanning reads Solana accounts. Vault transactions run on devnet.</Banner>
  </>;
}
