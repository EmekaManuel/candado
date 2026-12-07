import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

const paths = {
  lock: ["M6 10.5h12v9.5H6z", "M8.75 10.5V7.75a3.25 3.25 0 0 1 6.5 0v2.75"],
  unlock: ["M6 10.5h12v9.5H6z", "M8.75 10.5V7.75a3.25 3.25 0 0 1 6.3-1.1"],
  shield: ["M12 3.5l6.5 2.5v5c0 4.2-2.8 7.6-6.5 9.2-3.7-1.6-6.5-5-6.5-9.2V6L12 3.5z"],
  users: ["M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M3.5 19.5a5.5 5.5 0 0 1 11 0", "M15.5 5.2a3.3 3.3 0 0 1 0 6.8", "M17.5 14a5.5 5.5 0 0 1 3 5.5"],
  help: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M9.75 9.6a2.3 2.3 0 1 1 3.2 2.1c-.6.3-.95.8-.95 1.4v.4", "M12 16.5h.01"],
  key: ["M8 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M11.5 12h9", "M18 12v3", "M15.25 12v2"],
  scan: ["M4.5 8.5v-3a1 1 0 0 1 1-1h3", "M15.5 4.5h3a1 1 0 0 1 1 1v3", "M19.5 15.5v3a1 1 0 0 1-1 1h-3", "M8.5 19.5h-3a1 1 0 0 1-1-1v-3", "M8 12h8"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M16 16l4 4"],
  copy: ["M9 9h10v10H9z", "M15 9V5H5v10h4"],
  check: ["M5.5 12.5l4 4 9-9"],
  x: ["M7 7l10 10", "M17 7L7 17"],
  clock: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M12 7.5V12l3 2"],
  alert: ["M12 4.5l8.5 15h-17L12 4.5z", "M12 10v4", "M12 16.75v.01"],
  info: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M12 11v5", "M12 7.75v.01"],
  arrowRight: ["M5 12h14", "M13.5 6.5L19 12l-5.5 5.5"],
  chevronRight: ["M10 7l5 5-5 5"],
  upload: ["M12 15.5V5", "M7.5 9.5L12 5l4.5 4.5", "M5 15v3.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V15"],
  coins: ["M9 10.5c2.8 0 5-1 5-2.25S11.8 6 9 6 4 7 4 8.25s2.2 2.25 5 2.25z", "M4 8.25v6.5C4 16 6.2 17 9 17s5-1 5-2.25v-6.5", "M14 11.5c2.8 0 5 1 5 2.25v3.5c0 2.2-2.2 3.5-5 3.5"],
  refresh: ["M19.5 11a7.5 7.5 0 0 0-13.7-4L4.5 8.5", "M4.5 4.5v4h4", "M4.5 13a7.5 7.5 0 0 0 13.7 4l1.3-1.5", "M19.5 19.5v-4h-4"],
  external: ["M13.5 4.5h6v6", "M19.5 4.5L11 13", "M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1H10"],
  lattice: ["M4.5 4.5h15v15h-15z", "M4.5 9.5h15", "M4.5 14.5h15", "M9.5 4.5v15", "M14.5 4.5v15"],
  code: ["M8 6.5 2.5 12 8 17.5", "m16 6.5 5.5 5.5-5.5 5.5", "m14 4-4 16"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  github: ["M8 19c-3.5 1-3.5-2-5-2.5M16 21v-3.7a3.2 3.2 0 0 0-.9-2.5c3-.3 6.2-1.5 6.2-6.6a5.2 5.2 0 0 0-1.4-3.6A4.8 4.8 0 0 0 19.8 1S18.5.6 16 2.4a13.3 13.3 0 0 0-8 0C5.5.6 4.2 1 4.2 1a4.8 4.8 0 0 0-.1 3.6A5.2 5.2 0 0 0 2.7 8.2c0 5 3.2 6.3 6.2 6.6a3.2 3.2 0 0 0-.9 2.5V21"],
} as const;

export type IconName = keyof typeof paths;
export function Icon({ name, size = 16, className = "" }: { name: IconName; size?: number; className?: string }) {
  return <svg className={"cd-icon " + className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths[name].map(d => <path key={d} d={d} />)}
  </svg>;
}

export function Logo({ size = 22, wordmark = true }: { size?: number; wordmark?: boolean } = {}) {
  return <span className="cd-logo">
    <svg width={size} height={size} viewBox="0 0 24 26" aria-hidden="true">
      <path className="cd-mark-shackle" d="M7.5 10.2V7.5a4.5 4.5 0 0 1 9 0v2.7" />
      {Array.from({ length: 9 }, (_, i) => <rect key={i} className={i === 4 ? "cd-mark-lit" : "cd-mark-cell"} x={3 + i % 3 * 6.2} y={11.2 + Math.floor(i / 3) * 5} width="5.4" height="4.2" rx="1" />)}
    </svg>
    {wordmark && <span className="cd-logo-word" style={{ fontSize: Math.round(size * 0.75) }}>candado</span>}
  </span>;
}

export const cx = (...classes: (string | boolean | undefined)[]) => classes.filter(Boolean).join(" ");
export const short = (value: string, n = 6) => value.length > n * 2 + 2 ? value.slice(0, n) + "…" + value.slice(-n) : value;
export const formatNumber = (n: number | bigint) => n.toLocaleString("en-US");

export function Kbd({ children }: { children: ReactNode }) { return <kbd className="cd-kbd">{children}</kbd>; }

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  icon?: IconName;
  loading?: boolean;
  kbd?: string;
}

export function Button({ variant = "primary", size = "lg", icon, loading, kbd, disabled, className, children, type = "button", ...props }: ButtonProps) {
  return <button type={type} className={cx("cd-btn", "cd-btn-" + variant, "cd-btn-" + size, className)}
    disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
    {loading ? <span className="cd-spin" aria-hidden="true" /> : icon && <Icon name={icon} size={15} />}
    <span>{children}</span>{kbd && <Kbd>{kbd}</Kbd>}
  </button>;
}

export const statuses = {
  exposed: { icon: "unlock", label: "Quantum-exposed" },
  partial: { icon: "users", label: "Partly exposed" },
  locked: { icon: "lock", label: "Quantum-locked" },
  immutable: { icon: "shield", label: "Immutable" },
  unknown: { icon: "help", label: "Unknown" },
} satisfies Record<string, { icon: IconName; label: string }>;

export type Status = keyof typeof statuses;
export function StatusBadge({ status, label }: { status: Status; label?: string }) {
  return <span className={cx("cd-badge", "cd-tone-" + status)}><Icon name={statuses[status].icon} size={13} />{label ?? statuses[status].label}</span>;
}
export function StatusTile({ status }: { status: Status }) {
  return <span className={cx("cd-tile", "cd-tone-" + status)}><Icon name={statuses[status].icon} /></span>;
}

export function KeyFingerprint({ value, label, scheme, inline }: { value: string; label: string; scheme?: string; inline?: boolean }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (copy === "idle") return;
    const timer = window.setTimeout(() => setCopy("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [copy]);
  async function copyKey() {
    try { await navigator.clipboard.writeText(value); setCopy("copied"); }
    catch { setCopy("failed"); }
  }
  return <div className={cx("cd-fp", inline && "cd-fp-inline")}>
    {!inline && <span className="cd-label">{label}</span>}
    <div className="cd-fp-row">
      {scheme && <span className="cd-chip">{scheme}</span>}
      <code className="cd-mono cd-grow" title={value}>{short(value)}</code>
      <button type="button" className="cd-iconbtn" aria-label={copy === "copied" ? "Copied" : "Copy " + label} onClick={() => void copyKey()}>
        <Icon name={copy === "copied" ? "check" : "copy"} size={14} />
      </button>
    </div>
    <span className="cd-sr" aria-live="polite">{copy === "copied" ? "Copied to clipboard" : ""}</span>
    {copy === "failed" && <code className="copy-fallback" tabIndex={0}>{value}</code>}
  </div>;
}

export function ReadinessScore({ score, summary, animate }: { score: number | null; summary: string; animate?: boolean }) {
  const tone = score === null ? "unknown" : score >= 80 ? "locked" : score >= 40 ? "partial" : "exposed";
  const word = { unknown: "No score", locked: "Quantum-ready", partial: "Partly ready", exposed: "Not ready" }[tone];
  return <section className={cx("cd-panel cd-score", "cd-tone-" + tone)}>
    <div className="cd-score-head"><h2 className="cd-eyebrow cd-flush">Quantum readiness</h2><span className="cd-score-word"><Icon name={statuses[tone].icon} size={14} />{word}</span></div>
    <div className="cd-score-num">{score ?? "—"}<span>/100</span></div>
    <div className={cx("cd-ticks", animate && "ticks-locked")} role="meter" aria-label="Quantum readiness" aria-valuenow={score ?? undefined} aria-valuemin={0} aria-valuemax={100} aria-valuetext={score === null ? "No score" : undefined}>
      {Array.from({ length: 40 }, (_, i) => <span className={score !== null && (i + 0.5) * 2.5 <= score ? "on" : ""} key={i} style={{ animationDelay: i * 8 + "ms" }} />)}
    </div>
    <p className="cd-body-sm cd-muted cd-flush">{summary}</p>
  </section>;
}

const banners = {
  info: { icon: "info", status: "immutable" }, success: { icon: "check", status: "locked" },
  warning: { icon: "alert", status: "partial" }, danger: { icon: "alert", status: "exposed" },
} as const;

export function Banner({ tone = "info", title, children }: { tone?: keyof typeof banners; title?: string; children?: ReactNode }) {
  const { icon, status } = banners[tone];
  return <div className={cx("cd-banner", "cd-tone-" + status)} role={tone === "danger" ? "alert" : "status"}>
    <Icon name={icon} className="cd-banner-icon" size={15} /><div className="cd-grow">
      {title && <span className="cd-banner-title">{title}</span>}
      {children && <span className="cd-banner-body">{children}</span>}
    </div>
  </div>;
}

const signatureStates = {
  verified: { icon: "check", status: "locked", label: "Verified" },
  failed: { icon: "x", status: "exposed", label: "Rejected" },
  pending: { icon: "clock", status: "unknown", label: "Awaiting" },
  missing: { icon: "info", status: "unknown", label: "No owner signature" },
} as const;
export type SignatureState = keyof typeof signatureStates;

export function SignatureCheck({ title = "Two locks", cu, rows }: { title?: string; cu?: number; rows: { scheme: string; detail: string; state: SignatureState }[] }) {
  return <section className="cd-panel cd-sig">
    <div className="cd-sig-head"><h2 className="cd-title cd-flush">{title}</h2>{cu !== undefined && <span className="cd-mono cd-muted">{formatNumber(cu)} CU</span>}</div>
    <ol className="cd-timeline">{rows.map(row => {
      const state = signatureStates[row.state];
      return <li key={row.scheme} className={"cd-tl cd-tone-" + state.status}>
        <span className="cd-tl-dot"><Icon name={state.icon} size={13} /></span>
        <div className="cd-grow"><div className="cd-tl-name"><span className="cd-mono">{row.scheme}</span></div><div className="cd-body-sm cd-muted">{row.detail}</div></div>
        <span className="cd-tl-word">{state.label}</span>
      </li>;
    })}</ol>
  </section>;
}

export function TxResult({ ok = true, title, detail, cu, signature, href }: { ok?: boolean; title: string; detail?: string; cu?: number; signature?: string; href?: string }) {
  return <div role="status" className={cx("cd-tx", ok ? "cd-tone-locked" : "cd-tone-exposed")}>
    <span className="cd-tl-dot"><Icon name={ok ? "check" : "x"} size={13} /></span>
    <div className="cd-grow"><div className="cd-tx-title">{title}</div>{detail && <div className="cd-body-sm cd-muted">{detail}</div>}</div>
    {cu !== undefined && <span className="cd-mono cd-muted">{formatNumber(cu)} CU</span>}
    {signature && href && <a className="cd-link cd-mono" href={href} target="_blank" rel="noreferrer" aria-label={"View transaction " + signature + " on Solana Explorer"}>{short(signature, 4)}<Icon name="external" size={13} /></a>}
  </div>;
}

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog className="app-dialog cd-panel" ref={ref} aria-labelledby="dialog-title" onClose={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="cd-row"><h2 id="dialog-title" className="cd-title cd-flush cd-grow">{title}</h2><button className="cd-iconbtn" type="button" aria-label="Close dialog" onClick={onClose}><Icon name="x" /></button></div>
    {children}
  </dialog>;
}

export function CheckStep({ index, state, title, children }: { index: number; state?: "done" | "now"; title: string; children?: ReactNode }) {
  return <li className={state} aria-current={state === "now" ? "step" : undefined}>
    <span className="cd-check-n">{state === "done" ? <Icon name="check" size={12} /> : "0" + index}</span>
    <div className="app-check-content"><h3 className="cd-check-t cd-flush">{title}</h3>{children}</div>
  </li>;
}
