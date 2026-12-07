# Candado — design system

Candado ("padlock" in Spanish) puts a quantum-safe second lock on the keys that control Solana protocols: program upgrade authorities, mint authorities and treasuries. It scans what an address depends on, moves an exposed authority into a vault where every action needs the owner's Ed25519 signature **and** a Falcon-512 signature verified onchain, and keeps a Falcon-only recovery path with a public time delay.

This system covers Candado's web app (Scan → Lock → Use → Recover), its README screenshots, demo video and social posts. Dark is the primary theme; light is for docs, print and anyone who prefers it.

**The one line:** Solana's plan protects your wallet. Candado protects the keys that control everyone's wallets.

## Principles

1. **Serious, not scary.** Quantum risk invites hype. Candado states facts calmly ("A single Ed25519 key can replace this program's code") and always says what to do next.
2. **Show the proof.** Every safety claim shows evidence: "Verified onchain · 181,204 CU", a key fingerprint, an explorer link. Never "secured" without a receipt.
3. **Two locks, always visible.** Wherever an action happens, both signatures are shown side by side (SignatureCheck). The product is the second lock; make it tangible.
4. **Words carry meaning, colour repeats it.** Every status has a word and an icon. Nothing depends on telling green from red.
5. **Neutral about real protocols.** Scans of mainnet programs describe what an authority is, never judge the team behind it.

## Voice

- Plain, short sentences. Name the key, the action and the consequence.
- Verb-first buttons in sentence case: "Lock this authority", "Upgrade with both keys", "Cancel recovery".
- Explain the cryptography in one plain clause, then the term: "a post-quantum signature (Falcon-512)".
- Don't: fear words ("doomsday", "Q-day is coming"), exclamation marks, emoji, "military-grade", "unhackable", or any claim we can't show onchain.

| Instead of | Write |
| --- | --- |
| Your protocol is vulnerable! | A single Ed25519 key can replace this program's code. |
| Secured with PQC | Every upgrade needs your wallet and a Falcon-512 signature, checked onchain. |
| Error 0x1771 | Rejected: the Falcon-512 signature didn't match. Nothing changed. |
| Recovery pending | Started with the Falcon key alone. The owner can cancel for 0:42 more. |

## Design direction

Candado looks like the tools its users already trust: Linear, Vercel, Stripe. Quiet, precise and dense, so the one thing that matters on each screen is obvious.

- **Monochrome first.** The interface is ink on near-black (or near-white). The primary button is `ink`. Colour appears only when it means something: a status, a verified or rejected signature, the lit square in the logo.
- **Hairlines, not shadows.** 1px `line` borders and a faint inner highlight (`shadow-panel`) define panels. Real elevation (`shadow-pop`) is only for the focused scan bar and popovers.
- **Mono for machines, sans for people.** Addresses, fingerprints, compute units, timers and section markers are Geist Mono; everything people read is Geist.
- **Dense, not cramped.** 14px body, 32–40px controls, 64px list rows, generous page margins.
- **Keyboard-first.** ⌘K focuses the scan bar from anywhere; ↵ scans; Esc closes. Show hints with Kbd.

## Colour

| Group | Tokens | Use |
| --- | --- | --- |
| Neutrals | `bg`, `surface`, `surface-raised`, `surface-sunken`, `line`, `line-strong`, `ink`, `ink-muted`, `on-ink` | 95% of every screen. `ink` is also the primary button. |
| Quantum-locked | `locked`, `locked-soft`, `locked-ink` | Locked status, verified signatures, the lit logo square. Never a button fill. |
| Quantum-exposed | `exposed`, `exposed-soft`, `exposed-ink`, `on-exposed` | Single-key authorities, rejected signatures, danger buttons. |
| Partly exposed | `partial`, `partial-soft`, `partial-ink` | Ed25519 multisigs, recoveries in progress. |
| Immutable / info | `immutable`, `immutable-soft`, `immutable-ink` | No authority; info notes. Also `focus`. |
| Motif | `lattice` | The grid behind the cover and page headers only. |

Status colours always come with a word and an icon. `-ink` text passes 4.5:1 on its `-soft` background and on `surface` in both themes.

## Type

- **Geist** for UI and reading: `title-lg` 28/34 for page titles (−0.03em), `title` 16/24, `body` 14/22, `body-sm` 13/20, `label` 13/18 in `ink-muted`, sentence case.
- **Geist** 600 at 64px (−0.045em) for the one hero number per page (`display`).
- **Geist Mono** for `mono` (13/20) data and `eyebrow` (11px, uppercase, +0.08em) section markers such as "01 / SCAN". Eyebrows are the only uppercase text.
- Tabular figures for every number that changes.

## Layout and shape

- 4px base: `space-1` 4 · `space-2` 8 · `space-3` 12 · `space-4` 16 · `space-5` 20 · `space-6` 24 · `space-8` 32 · `space-12` 48.
- App shell: 56px top bar (logo / breadcrumb, ⌘K, network pill, wallet), content max `content-max` 1040px, 40px top padding.
- Radii: `radius-sm` 4 (kbd, chips), `radius-md` 6 (buttons, inputs, rows), `radius-lg` 12 (panels, lists, scan bar), `radius-full` (badges).
- Panels: `surface`, 1px `line`, `radius-lg`, `space-5` padding, `shadow-panel`.

## The lattice motif

Falcon-512 is lattice cryptography, so the brand's one decorative device is a grid. The logo is a shackle over a 3×3 grid of squares with the centre square lit green; the cover and page headers use a faint 64px `lattice` grid; the readiness score is a 40-tick bar. Never use glowing circuits, 3D locks, gradients or "quantum" particle effects.

## Iconography

Stroke icons, 1.6 stroke at 16px, round caps, `currentColor`. Status icons: `lock` locked, `unlock` exposed, `users` partial, `shield` immutable, `help` unknown. Status tiles (32px, tinted) lead list rows and cards.

## Motion

Short and functional: 120–150ms for hovers and focus, 500ms for meters. The only celebratory motion: after a lock, the score ticks fill left to right (8ms stagger) and the row's badge crossfades from exposed to locked. Respect reduced motion.

## Components

| Component | Use |
| --- | --- |
| Logo | Grid padlock mark and lowercase wordmark |
| Icon, Kbd | Icon set; keyboard hints |
| Button | primary (ink), secondary, ghost, danger |
| StatusBadge | The five readiness states |
| ReadinessScore | Hero number plus 40-tick lattice bar |
| AuthorityRow | Dense list row for scan results (default) |
| AuthorityCard | Detail panel for one authority |
| SignatureCheck | Ed25519 → Falcon-512 timeline with compute units |
| KeyFingerprint | Mono address or fingerprint with copy |
| StepNav | 01 Scan — 02 Lock — 03 Use — 04 Recover |
| RecoveryCountdown | Mono timer, thin meter, cancel or complete |
| Banner | One-line note; colour in the icon only |
| AddressInput | The ⌘K command-bar scan box |
| TxResult | One-row transaction outcome with CU and explorer link |
| SiteHeader, SiteFooter | Marketing site navigation and footer |
| AppShell | App frame: sidebar (Workflow, Manage), top bar with breadcrumb and wallet |
| CodeBlock | Code sample with filename and copy |

## Pages

| Page | Route | Purpose |
| --- | --- | --- |
| LandingPage | `/` | What Candado is, why now, how it works, specs, roadmap, threat model, SDK, FAQ |
| ScanScreen | `/app/scan` | Paste an address, see its authorities and readiness |
| LockScreen | `/app/lock/:address` | Guided move of one authority into a vault |
| UseScreen | `/app/use/:vault` | Upgrade, mint or transfer with both keys; "Try without Falcon" |
| RecoverScreen | `/app/recover/:vault` | Falcon-only recovery with its public delay |
| VaultScreen | `/app/vaults/:id` | Vault dashboard: keys, protected authorities, activity |

First-time visitors always land on `/`. "Launch app" and ⌘K go to `/app/scan`. Every app page uses AppShell and the same header pattern (eyebrow, title, one-line explanation, StepNav).

The bundle exposes them on `window.Candado`. The production app should mirror these names, props and class structure.

## Building with this system

- Read `tokens.json` for every value; never hard-code a colour outside it.
- One primary button per screen. Destructive or deliberately unsafe actions use `danger` and a confirmation.
- Every Falcon-checked action shows a SignatureCheck and then a TxResult with compute units and an explorer link.
- Scan results are an AuthorityRow list beside a ReadinessScore panel; AuthorityCard is for detail views.
- ⌘K focuses the scan bar on every page.
- Every page that reads chain data shows which network it reads (chip in the app bar or input).
- Show "Devnet only · unaudited" in an info Banner on Lock, Use and Recover.
