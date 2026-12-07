# PROGRESS

## Pinned tool versions (checked 2026-12-07)
- rustc / cargo 1.86.0
- Solana CLI (Agave) 4.1.2
- Anchor CLI 1.2.2
- Node v24.12.0
- pnpm 10.26.2 (npm 11.6.2)
- git 2.39.5
- Note: compatibility of Rust 1.86 / Anchor 1.2.2 with `solana_falcon512` is unverified; Prompt 1 will confirm.

## Day plan
| Day | Work | Prompt |
| --- | --- | --- |
| Wed 9 Dec | Setup + Falcon spike (go / no-go) | 0, 1 |
| Thu 10 Dec | Vault core: create, activate (proof of possession), message format, nonce | 2 |
| Fri 11 Dec | Actions (upgrade, authorities, mint, treasury) + recovery and rotation | 3, 4 |
| Sat 12 Dec | SDK + CLI + scanner | 5, 6 |
| Sun 13 Dec | Web app: Scan, Lock, Use, Recover | 7 |
| Mon 14 Dec | Security review, threat model, fuzz/negative tests | 8 |
| Tue 15 Dec | README, X post, demo video | 9 |
| Wed 16 Dec | Final audit, submit | 10 |

Cut order if behind: Token-2022 extension scanning, treasury transfers, owner rotation, wallet scan mode.
Never cut: onchain Falcon verify, "try without Falcon" rejection, recovery with delay, threat model, tests.

## Done
- Prompt 0 scaffold (repo layout, .gitignore, .env.example files, LICENSE, CREDITS.md).

## Next
- Prompt 1: Falcon spike (go / no-go). Needs a funded devnet keypair first.

## Measured numbers

## Known issues

## Decisions
- 2026-12-07: Scaffold done before 9 Dec at user's explicit instruction; scaffold contains no product code.
- Deadline conflict: build-prompts.md says 10:00pm Lagos (header) vs 6pm Lagos (Prompt 10 heading). Planning against 6pm Lagos until confirmed.
- Renamed CLAUDE (1).md -> CLAUDE.md and build-prompts (2).md -> build-prompts.md.
- Naming: lowercase `candado` / `@candado/sdk` everywhere (npm requires lowercase).
