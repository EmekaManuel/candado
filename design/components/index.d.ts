// Candado components, exposed on window.Candado by components/bundle.js.
import * as React from 'react';

export type Status = 'exposed' | 'partial' | 'locked' | 'immutable' | 'unknown';
export type IconName = 'lock' | 'unlock' | 'shield' | 'users' | 'help' | 'key' | 'scan' | 'search' | 'copy' | 'check' | 'x' | 'clock' | 'alert' | 'info' | 'arrowRight' | 'chevronRight' | 'upload' | 'coins' | 'refresh' | 'external' | 'code' | 'github' | 'lattice';

/** Shackle over a 3x3 grid with the centre square lit, plus the lowercase wordmark. */
export function Logo(props: { size?: number; wordmark?: boolean; className?: string }): React.ReactElement;
/** 24px stroke icon in currentColor. Pass label only when it stands alone. */
export function Icon(props: { name: IconName; size?: number; strokeWidth?: number; label?: string; className?: string }): React.ReactElement;
/** Keyboard shortcut hint. */
export function Kbd(props: { className?: string; children: React.ReactNode }): React.ReactElement;
/** Verb-first action button. One primary per screen. */
export function Button(props: { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'lg' | 'md'; block?: boolean; icon?: IconName; loading?: boolean; disabled?: boolean; kbd?: string; type?: 'button' | 'submit'; onClick?: () => void; className?: string; children: React.ReactNode }): React.ReactElement;
/** One of the five quantum-readiness states, as word + icon. */
export function StatusBadge(props: { status: Status; label?: string; size?: 'md' | 'lg'; className?: string }): React.ReactElement;
/** 0–100 hero number over a 40-tick bar: 80+ Quantum-ready, 40–79 Partly ready, under 40 Not ready. */
export function ReadinessScore(props: { score: number; label?: string; summary?: string; className?: string }): React.ReactElement;
/** Dense list row for one scanned authority (wrap rows in .cd-list). */
export function AuthorityRow(props: { kind?: string; title?: string; status: Status; address?: string; reason?: string; action?: React.ReactNode; className?: string }): React.ReactElement;
/** Detail panel for one authority: status, holder, plain reason and the next step. */
export function AuthorityCard(props: { kind?: string; status: Status; title?: string; address?: string; scheme?: string; reason?: string; next?: string; action?: React.ReactNode; className?: string }): React.ReactElement;
/** The two locks on an action, with measured compute units. */
export function SignatureCheck(props: { title?: string; cu?: number; rows: { scheme: string; role?: string; state: 'verified' | 'pending' | 'failed' | 'missing'; detail?: string }[]; className?: string }): React.ReactElement;
/** Monospace address or fingerprint, shortened in the middle, with copy. */
export function KeyFingerprint(props: { value: string; label?: string; scheme?: string; full?: boolean; inline?: boolean; className?: string }): React.ReactElement;
/** Scan, Lock, Use, Recover. current is the index on screen. */
export function StepNav(props: { current?: number; steps?: string[]; className?: string }): React.ReactElement;
/** A Falcon-only recovery waiting out its public delay. */
export function RecoveryCountdown(props: { secondsLeft: number; totalSeconds: number; demo?: boolean; newOwner?: string; onCancel?: () => void; onComplete?: () => void; className?: string }): React.ReactElement;
/** Short message: info, success, warning or danger. */
export function Banner(props: { tone?: 'info' | 'success' | 'warning' | 'danger'; title?: string; action?: React.ReactNode; className?: string; children?: React.ReactNode }): React.ReactElement;
/** The scan box with network chip, hint or error. */
export function AddressInput(props: { id?: string; label?: string | false; value?: string; defaultValue?: string; network?: string; hint?: string; error?: string; buttonLabel?: string; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void; onScan?: () => void; className?: string }): React.ReactElement;
/** Transaction outcome with compute units and an explorer link. */
export function TxResult(props: { ok?: boolean; title?: string; detail?: string; cu?: number; signature?: string; href?: string; className?: string }): React.ReactElement;
/** Marketing header: logo, section links, "Get the SDK" (secondary) and "Launch app" (primary). GitHub lives in the footer. */
export function SiteHeader(props: { links?: string[]; cta?: string; sdkCta?: string; kbd?: string; className?: string }): React.ReactElement;
/** Marketing footer: brand, devnet status, "Star on GitHub" button, link columns and fine print. */
export function SiteFooter(props: { columns?: [string, string[]][]; github?: string; className?: string }): React.ReactElement;
/** App frame with sidebar navigation and a top bar. active: scan | lock | use | recover | vaults | activity. */
export function AppShell(props: { active?: string; crumbs?: string[]; wallet?: string; topRight?: React.ReactNode; className?: string; children?: React.ReactNode }): React.ReactElement;
/** Code sample with filename tab and copy button. Use spans with classes k, s, c, f for keywords, strings, comments, functions. */
export function CodeBlock(props: { filename?: string; code?: string; className?: string; children?: React.ReactNode }): React.ReactElement;
