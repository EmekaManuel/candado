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
- 2026-12-08 completion pass:
  - Browser harness extended and run against the redeployed site: + demo beacon deploy/lock, "Try without Falcon" on the upgrade (onchain Custom 6000, `4dzYpQVy…`), beacon upgrade v1 → v2 in the browser (215,984 CU, ping log `beacon v2`), treasury funded and transfer with both keys (197,938 CU). All steps passed; burner swept back.
  - `scripts/squads/all-actions-devnet.ts`: every action once on devnet, incl. transfer_token, set_mint_authority (mint, freeze), set_program_authority, stage/rotate/activate Falcon key, rotate_owner. Passed twice (old and new limits). Evidence: `docs/evidence/all-actions-devnet.json`. Hardened after a public-RPC 429 crashed a run before its sweep (funds recovered): pauses between steps and a crash handler that sweeps first.
  - SDK `COMPUTE_UNITS` set to devnet max + 30% (245–290k; was 415–460k); integration script and all-actions run passed with them. SDK 0.1.1.
- Post-Prompt 8 verification (2026-12-07):
  - **CU gap explained and fixed.** The workspace release profile's `overflow-checks = true` also applied to `solana_falcon512`. A per-package override builds only the verifier without overflow checks; Candado keeps them. LiteSVM `activate_vault` went 328k → 184k CU. New test `sbf_verifier_rejects_corrupted_signatures_and_messages` (384 corrupted signatures, 64 messages with other expiry slots). Deployed to devnet: tx `5dTJzcP9…f3dG`, 456,272 B, sha256 `1fdb7e65…806265`, `solana program dump` identical.
  - `scripts/integration-devnet.sh` passed again on the new build (vault `FAqS5ip3…cvfm`, beacon `4YVt8t8x…yf6j`, mint `FT6pHg7r…xNF`). See Measured numbers (post-Prompt 8).
  - **Squads v4 owner, end to end on devnet:** `scripts/squads/squads-owner-e2e.ts` (2-of-3 multisig; create/activate via transaction buffers; register; threshold refusal `InvalidProposalStatus`; Squads-approved bad Falcon refused `BadFalconSignature`; upgrade v1 → v2; Falcon-only recovery cancelled by a Squads proposal). Summary: `docs/evidence/squads-owner-e2e-devnet.json`. No program change.
  - **Live web app verified in headless Chrome** (`scripts/browser/live-e2e.mjs`, throwaway Wallet Standard wallet against https://candado-two.vercel.app): connect, Falcon key, create + activate, test mint, lock, Try without Falcon (onchain `Custom(6000)`, tx `5Vyn5Cko…e1e4`), mint with both keys (213,562 CU), Falcon-only recovery, countdown ticking (01:00 → 00:57), owner cancel, restart, 60 s wait, complete. Screenshots in `docs/screenshots/live/`.
  - Found while verifying: on one run the RPC reported the "Try without Falcon" transaction as confirmed with `BadFalconSignature`, but it never reached devnet history (`getSignatureStatuses` null; likely a dropped fork), and the app still said "Rejected onchain" with a dead explorer link. Fix (deployed to https://candado-two.vercel.app on 2026-12-07): the SDK polls history up to 6 s for failed transactions, and the app only says "onchain" once it has read the transaction back; otherwise it says "Rejected · BadFalconSignature (RPC status)".
- Prompt 8 rollout (2026-12-07):
  - The hardened program is deployed to devnet: [tx 2HZTjE…](https://explorer.solana.com/tx/2HZTjELogtDpgnJKDz64AeXxPncQotMo9S5A2semy5Xr48mA18bMLbQnkyqgqEdkjUtr4ZKe9F8MXMdYhfV65aik?cluster=devnet). 464,200 B, sha256 `675cd615…8f03`; `solana program dump` is byte-identical. The program account was extended from 459,176 B; cost ~0.015 SOL.
  - Before deploying: 68 LiteSVM + 9 host tests and SDK 44/44 + API 6/6 green on a fresh build.
  - `scripts/integration-devnet.sh` passes end to end on it from a fresh wallet:
    - vault `FFXJht7G…c1U5`, beacon `7NSqX1ro…dz4y`, mint `Ac87Wozg…FKet`;
    - upgrade with payload digest: 343,434 CU / 1,166 B;
    - init_recovery 319,290–329,469 CU; cancel 3,456 CU; complete 3,476 CU.
- SDK published to npm as `@candado/sdk` 0.1.0 (org `candado`). Package README and LICENSE added. `prepublishOnly` builds and runs the tests.
- Prompt 8 defensive review. The threat model records all instructions, trust assumptions, recovery trade-offs, findings and regression tests. Credits distinguish Blueshift’s onchain verifier, PQClean’s Rust test signer, and the Falcon reference WASM signer used by the SDK and browser. The landing page and threat model identify native upgrade-authority CPI and delayed recovery as Candado’s contribution. The Squads PDA owner path is documented as a composition option awaiting end-to-end validation. [Threat model](docs/THREAT_MODEL.md) · [Cryptography credits](CREDITS.md)
- Prompt 8 hardening. Upgrade approvals include the full buffer payload digest. Recovery cancellation ends at the same deadline at which completion opens. Finalization moves the nonce forward, and effective key changes wait for pending recovery to resolve. Recovery validates deadlines and reserved owner addresses. The SDK rejects integers that would round or wrap before signing.
- Prompt 8 verification. Offline SBF build, 68 LiteSVM tests, 9 program host tests, the exhaustive Falcon verifier fixture, 44 SDK tests, and 6 API tests passed. Program Clippy, strict TypeScript checks, and the app production build passed. The message checks cover 128 generated messages, all 40,035 one-byte alternatives to a signed fixture, and every pairwise swap across seven distinct account keys.
- Prompt 7 revised design implemented in `app/` using the supplied `design/` tokens, styles and screen references. Public landing page, app sidebar, address-specific workflow routes, and a vault dashboard with paginated activity. The browser workflow uses Vite, React, TypeScript and Solana Wallet Adapter. The landing page links its compute claims to recorded devnet transactions and offers the packaged SDK.
- Prompt 7 devnet browser coverage: mainnet and devnet scans, Falcon WASM key generation and encrypted backup round trip, vault creation and activation, beacon deployment and lock, test mint lock, beacon v1 → v2, and minting. The test used disposable Wallet Standard signers. A fresh Phantom profile connected. Production build and strict typecheck pass. SDK 39/39 and API 6/6 tests pass.
- Prompt 6 scanner + readiness score (docs/SCANNER.md):
  - `sdk/src/scan` (also exported as `@candado/sdk/scan`, no Falcon/WASM, browser-safe):
    - read-only `ScanSource` (connection, record, strict replay);
    - decoders for upgradeable loader, loader v4, BPF loader 1/2, SPL mint, every Token-2022 mint extension authority, Squads v4 Multisig (layouts from the programs' source);
    - controller resolution: Ed25519 / Candado vault signer / Squads v4 vault / other PDA. Candidates come from recent transactions and only count once the account decodes;
    - status words + icons, plain-English reasons, "next" line, weighted score;
    - wallet mode (programs + mints it controls; address-exposure note).
  - `api/`: Web-standard `GET /api/scan?address=` (Vercel function `api/scan.ts`, local `node api/dev-server.ts`). Mainnet only, `MAINNET_RPC_URL` server-side and checked by genesis hash, 60 s cache (memory + `s-maxage`), per-IP rate limit, errors never echo upstream text. Tested live against the public mainnet RPC (MISS then HIT).
  - CLI: `candado scan <address> [--mainnet] [--json]`.
  - Fixtures: real mainnet + devnet data recorded with `sdk/scripts/record-fixtures.mjs` (`sdk/test/fixtures/`). 23 scanner tests + 6 API tests; sdk 37/37, api 6/6 green.
- Prompt 5 SDK + CLI:
  - `sdk/` (@candado/sdk, ESM, Node + browser):
    - message builder matching the Rust vectors;
    - Falcon wrapper over falcon512-js (sign, pad to 666 B, verify);
    - encrypted key files (scrypt + AES-256-GCM);
    - Borsh vault decoder;
    - builders for every program instruction, plus loader/SPL SetAuthority and buffer helpers;
    - ComputeBudget per action (measured CU + 30%);
    - high-level flows;
    - devnet guard (genesis hash check).
    - 14 vitest tests green, including 200 JS signatures verified by the Rust `pqcrypto-falcon` tool.
  - `cli/` (`candado`): keygen, vault create/show, lock program|mint, upgrade (`--without-falcon`), unlock, mint, transfer sol|token, recover start|cancel|complete, rotate-owner, ping, scan (replaced by the full scanner in Prompt 6). Refuses mainnet by URL and by genesis hash.
  - `scripts/integration-devnet.sh` passes end to end on devnet from a fresh wallet (see Measured numbers, Prompt 5).
  - Before Prompt 5, the Prompt 4 build was deployed to devnet (verified byte-identical with `solana program dump`), after releasing beacon from the old vault.
- Prompt 4 recovery and rotation: init_recovery (Falcon only, any fee payer), cancel_recovery (owner), complete_recovery (anyone after eta), rotate_owner (owner + Falcon), stage_falcon_key / rotate_falcon_key / activate_rotated_key, demo flag. 11 recovery tests; full suite 67 litesvm + 4 unit tests green.
- Prompt 3 actions: register_authority; upgrade_program, set_program_authority, mint_to, set_mint_authority, transfer_sol, transfer_token (all through verify_falcon, vault signer PDA CPIs); demo/beacon v1/v2; scripts/beacon-write-buffer.sh; scripts/devnet-demo.cjs (temporary devnet driver, removed in Prompt 5). 46 action tests + 10 vault tests + 4 unit tests green. Devnet: beacon locked to the vault, upgraded to v2 through Candado, ping logs "beacon v2".
- Prompt 2 vault core: program/programs/candado (Vault, message.rs, verify_falcon helper, create_vault, activate_vault); docs/MESSAGE_FORMAT.md + docs/message-vectors.json; 10 litesvm tests + 4 host unit tests green; deployed to devnet and smoke-tested with a JS (falcon512-js) signer. Spike program deleted (signer tool kept at program/signer).
- Prompt 1 Falcon spike (program/spike): store_key + verify on devnet, Rust + JS signers cross-tested. See Measured numbers and Decisions.
- Prompt 0 scaffold (repo layout, .gitignore, .env.example files, LICENSE, CREDITS.md).

## Next
- One outside team: scan/lock feedback (kit in `docs/OUTREACH.md`).
- Prompt 9: README, launch post, and demo video. Wait for user confirmation before starting.

## Measured numbers (post-Prompt 8, devnet, 2026-12-07, verifier without overflow checks)

| Action | CU | Size |
|---|---|---|
| create_vault | 57,712 | 1,195 B |
| activate_vault | 193,475 | 934 B |
| upgrade_program | 211,250 | 1,166 B |
| mint_to (+ ATA create) | 200,240 | 1,074 B |
| transfer_sol | 187,774 / 188,069 | 1,041 B |
| init_recovery | 185,641 / 195,391 | 966 B |
| cancel / complete recovery | 3,456 / 3,476 | 251 B |
| Squads execute → activate_vault | 204,460 | 512 B |
| Squads execute → upgrade_program (Squads → Candado → loader) | 231,057 | 743 B |
| Squads buffer create (1,030 B upgrade message) | 17,782 | 1,215 B |
| Browser mint_to (live app, incl. ATA create) | 213,562 / 219,792 | n/a |
| Browser upgrade_program (live app) | 215,984 | n/a |
| Browser transfer_sol (live app) | 197,938 | n/a |
| transfer_token | 190,501–201,202 | 1,107 B |
| set_mint_authority | 189,282–199,534 | 1,067 B |
| set_program_authority | 194,586–207,703 | 1,068 B |
| stage_falcon_key | 60,131–66,131 | 1,179 B |
| rotate_falcon_key / activate_rotated_key | 186,359–186,846 / 186,969–196,614 | 967 B |
| rotate_owner | 185,085–185,521 | 966 B |

LiteSVM: activate_vault 183,940 CU (was ~328k), create_vault 57,713. Rust tests: 46 + 12 + 11 LiteSVM, 9 host, 1 fixture. SDK 44 tests, API 6.

## Measured numbers (Prompt 8, local LiteSVM, 2026-12-07)

- The beacon upgrade with its payload digest used 343,241 compute units in the end-to-end fixture and fit in a 1,166-byte legacy transaction.
- Recovery initiation used up to 329,400 compute units in this run. Cancellation and completion used 3,457 and 3,477 respectively, each in a 251-byte transaction.
- The Rust signer test verified all 40,035 one-byte mutations against Blueshift’s host verifier in 0.25 seconds. The unchanged message verified with the same signature.

## Measured numbers (Prompt 7, browser exercise, 2026-12-07)

- Falcon activation used 317,403 CU. The beacon authority transfer and registration used 13,253 CU.
- Test mint authority transfer and registration used 10,994 CU. [Devnet receipt](https://explorer.solana.com/tx/5coSWqaT86sXhUztwhUfc1qxGNpoU1fjopmpmE6MZEtCHeM1h3UQmWQGTz9wh84kQvvxdyFbG3JEcbVWDTwjJ83P?cluster=devnet)
- Atomic beacon upgrade with the buffer authority handoff used 341,564 CU. Browser ping changed from `beacon v1` to `beacon v2`. [Devnet receipt](https://explorer.solana.com/tx/4P5ivJrpK77DEJ1Xn37CzC3sqv421xV3R9XDueaG2tnwgNBqZd6sXHiMUvq5QDReLWG4qTQocBgRwcnit5c3VAkm?cluster=devnet)
- Minting with both keys used 337,316 CU. [Devnet receipt](https://explorer.solana.com/tx/2GHKc2Xk6tkWQL3dXMCs2mYzfN6KtuG9Ntb6gxh4FrgyvS6Vudp5SiNTYu2YcDD2gGtYtoBcyBaaeNzHP7PiTq7L?cluster=devnet)
- [Landing](docs/screenshots/prompt-07-landing.png), [Scan](docs/screenshots/prompt-07-scan.png), [Lock](docs/screenshots/prompt-07-lock.png), [Use](docs/screenshots/prompt-07-use.png), and [mobile Scan](docs/screenshots/prompt-07-mobile.png).

## Scanner results on the fixtures (Prompt 6, recorded 2026-12-07; neutral readout)
| Target | Kind | Authority | Says | Score |
| --- | --- | --- | --- | --- |
| Solend `So1end…` | program | upgrade: single Ed25519 key `RY93…mJfh` | Quantum-exposed | 0 |
| Drift `dRifty…` | program | upgrade: Squads v4 vault #0 of `7qip…JtM`, 4 of 5 voters (6 members, all Ed25519), 1 h time lock | Partly exposed | 50 |
| Orca Whirlpools `whirL…` | program | upgrade: Squads v4 vault #0 of `BQsD…iEjF`, 5 of 9 voters (13 members, all Ed25519), 1 day time lock | Partly exposed | 50 |
| Squads v4 `SQDS4…` | program | upgrade: none | Immutable | 100 |
| Memo v2 `MemoSq…` | program (BPF loader 2) | none | Immutable | 100 |
| Phoenix `PhoeNiX…` | program | upgrade: PDA `8mv7…itEq`; its transactions invoke Squads v3 (not decoded) | Unknown | 25 |
| USDC `EPjF…Dt1v` | SPL mint | mint: single key; freeze: single key | Quantum-exposed ×2 | 0 |
| BONK `DezX…B263` | SPL mint | mint: none; freeze: none | Immutable ×2 | 100 |
| PYUSD `2b1k…4GXo` | Token-2022 mint | mint: single key; freeze + 9 extension authorities (close, permanent delegate, transfer fee ×2, confidential transfer, confidential transfer fee, transfer hook, metadata pointer, metadata update): one single key. All 11 match `spl-token display` | Quantum-exposed ×11 | 0 |
| beacon `JAU2…aAT` (devnet) | program | upgrade: Candado vault signer of `52ip…NsM` (active, demo, 60 s delay) | Quantum-locked | 100 |
| beacon `B9kB…vimD` (devnet) | program | upgrade: single key | Quantum-exposed | 0 |
| mint `EL5N…i36` (devnet) | SPL mint | mint: Candado vault signer; freeze: none | Locked + Immutable | 100 |
| vault `52ip…NsM` (devnet) | -> vault signer | holds beacon `JAU2…` | Quantum-locked | 100 |
| devnet key `33aS…689y` | wallet | upgrade authority of beacon `B9kB…` and of the Candado program | Quantum-exposed ×2 | 0 |

Other mainnet reads during development (not fixtures): Raydium AMM v4 / CLMM, Pump.fun, Kamino Lend: Squads v4 vaults (Partly exposed). Meteora DLMM: PDA whose transactions invoke Squads v3 (Unknown). Metaplex Token Metadata: Immutable. JUP and wSOL mints: Immutable.
Scan time on the public mainnet RPC: Ed25519/immutable targets 0.2–1.3 s; Squads v4 1.5–3.5 s; undecoded PDAs up to the 20 s history budget (rate limits).

## Measured numbers (Prompt 5, devnet integration run, 2026-12-07)
`bash scripts/integration-devnet.sh` -> ALL PASSED. Vault `52ipHxvaSJ5AuRFbCt7D9RaqyUxFcceNmuAEhxQ2BNsM`, signer `7dqPYVEhx9tugfR4GBnmrNH49n7nvnEvaiVu6bcq5EYv`, beacon `JAU2MU1R9ZkxCYYaH4YEP1SYUi51Y4g1xNjK2uU18aAT`, mint `EL5NeNVu5LE6EB2AvkRi1HNuoznSnKG2dw39kDbo4i36`.

| Step | CU | Tx bytes | Tx |
| --- | --- | --- | --- |
| create_vault (demo, 60 s) | 109,049 | 1,195 | [4cyZwG…](https://explorer.solana.com/tx/4cyZwGX4psUWDk1RMuLmDguxxS3UzdU6TQ2FEJpwJsJaLYMHbFSu2RsJABSPXPpzDj9DiGgN6umDaLZEaQzvJSaw?cluster=devnet) |
| activate_vault (Falcon PoP) | 327,301 | 934 | [3xYNYq…](https://explorer.solana.com/tx/3xYNYqXDEsyVVQuQgfFLjW6oo7eV8WQZFDbCd7WafQwj2cBtrS5Jb1yB1oRNfLjSeVZk4jTwb18T16fQ7oSKx8F4?cluster=devnet) |
| lock program (loader SetAuthority + register, one tx) | 16,253 | 459 | [5xuRg6…](https://explorer.solana.com/tx/5xuRg6TyKqRqV5pBrqzd4JQZawFsybqfAqNNsTXKHUvqbUSNJqmCx7AEvWM7LHEEqCUCgr72spE277yb5PNGoCjv?cluster=devnet) |
| upgrade_program beacon v1 -> v2 | 332,404 | 1,166 | [3rNuZC…](https://explorer.solana.com/tx/3rNuZCL7rB9U2KcDwF8zQTY5DRdyyKuUERnRoYBD3AydtSd9dQ9DyQVyoD9gc8ipnYc7xNj3dn1oZMJ5RuhVLnJc?cluster=devnet) |
| lock mint (SPL SetAuthority + register) | 10,994 | 457 | [fzu3KV…](https://explorer.solana.com/tx/fzu3KVAWwZ5ngt47LPSimtg9hNiQsdfGhMiavEgNoUCMDUpPqYpVStjPTRUkjNB7Zy1JCnEm8XKHwHzDXRmRYjn?cluster=devnet) |
| mint_to 1000 | 333,612 | 1,074 | [41DHS5…](https://explorer.solana.com/tx/41DHS5m2Zs8DVqamFAQK53wTqbSnATSLbA62dY61S2frHWKKJ2aMZziJUyxfCPX2FKTo6CnC4M8nbfcQ4KE2ACDe?cluster=devnet) |
| transfer_sol 0.005 SOL | 331,092 | 1,041 | [3eSDzk…](https://explorer.solana.com/tx/3eSDzkkZrHPQbsgKsEEH1om2deqgcbr1nGzts8z5jEiDasRqf1Cdsk8cp64NXyLZASyvmtaZLUYqT3pvXDtettWU?cluster=devnet) |
| init_recovery (Falcon only) | 328,025 | 966 | [vRjmQa…](https://explorer.solana.com/tx/vRjmQaYqU7ppWvLUUzVTvgwin3bz83nRgXQLfRhNfqfxD6qM2zTyF9C2YoS6hTDZ9t9M8nhiaQzMUv4YXh4zNP4?cluster=devnet) |
| cancel_recovery (owner) | 3,273 | 251 | [3LZwBH…](https://explorer.solana.com/tx/3LZwBHWgNCCjcfTU46SFmCCTcYxpw7in2MkfZEmRhJcmHbVYvUDFAboRyfVN4bMEp1oD6eAy89V9GC3LhBsyPjsT?cluster=devnet) |
| complete_recovery (after 60 s) | 3,466 | 251 | [4skR2r…](https://explorer.solana.com/tx/4skR2r9JKgJ918ZcWbHdCj6SGJFJR19QVNYcgjRUyw7WGZujiTa5iipEYY31PqTV4rGFnxH9sNrNAspJ5vPPYqcX?cluster=devnet) |
| transfer_sol by the new owner | 322,220 | 1,041 | [27oVo5…](https://explorer.solana.com/tx/27oVo5azd62xLotAnJcAbDvnxu5cE1dfNAhrQQcAe6Chz7EDCHXG7bbFNMsKszcDZjXgahmm1iVqHuPXCGHdUV79?cluster=devnet) |

Rejections checked onchain/in simulation:
- upgrade without Falcon -> BadFalconSignature;
- old upgrade key after lock -> loader "Incorrect authority";
- old mint key after lock -> "owner does not match";
- complete_recovery before eta -> RecoveryNotReady;
- old owner after recovery -> NotOwner.

CU varies ±3k between runs (PDA bump search). Every measured value is under the SDK's limit (measured max + 30%). One full run costs ~0.05 SOL net (the script returns leftover SOL to the funder).

## Measured numbers (Prompt 4, litesvm)

| Instruction | CU | Tx bytes (of 1,232) |
| --- | ---: | ---: |
| init_recovery | 317,931 to 327,898 | 966 |
| cancel_recovery | 3,274 | 251 |
| complete_recovery | 3,467 | 251 |
| rotate_owner | 317,996 | 966 |
| stage_falcon_key (no compute-budget ix) | 99,649 | 1,179 |
| rotate_falcon_key | 330,167 | 967 |
| activate_rotated_key | 330,713 | 967 |
| create_vault with demo flag (no compute-budget ix) | 98,549 | 1,195 |

- Program size 459,176 B (was 404,784 B on devnet); the next devnet deploy extends the account again (~0.38 SOL rent).

## Measured numbers (Prompt 3)
- Program redeployed (404,784 B, account extended). Beacon: `B9kBRym3zWV9uSyUjiYA8jtJMkRD3TqJR4LdqWTEvimD`. Demo vault (owner = devnet CLI key, id 1): `Dx1mZGYXX6Qd1dRKiyN8Q4LnytZLZwEUR4xMhp2R4FqS`, vault signer `3Gf9FG35UN2dtgzyjsKBQ9SpNZGW1qLLLY32VFetSMLn`.
- Devnet demo path:
  - ping v1: https://explorer.solana.com/tx/5thjFbc9xUgZ6geFf6LCYWzuARvH1HmLjRCrEdfzMGjXs7Q8Ac5FvWNMAbdE79qFAk1rMNNC5sbGwmNvCHf1mYt4?cluster=devnet
  - create_vault 99,899 CU / 1,194 B: https://explorer.solana.com/tx/3e4nzVJRosksXfJ4cxLpvuUsV5PAdsYojQn3e3meEQ468QgjM5nSZ8vuq1xmaFuTfzLYpjQE8iGf5x19UWSLaaCq?cluster=devnet
  - activate_vault 327,795 CU / 934 B: https://explorer.solana.com/tx/4XPeCRwUTAUwn1Vw3HiMyyqm6a26rTa2nepfR2nWEJGvrusgJwuiVMSK5ZhcvdrfF88F6mrWfPZ8YEurKwSvNTxs?cluster=devnet
  - beacon upgrade authority moved to vault signer with `solana program set-upgrade-authority` (old key signs, `--skip-new-upgrade-authority-signer-check`)
  - register_authority 13,698 CU / 377 B: https://explorer.solana.com/tx/9V229xYh9EnjSp6RGE4Gpp3G9briWBAL9V9xCsrrj8ccgPN4G3N6F12pjms4hz39tubVf1Q3qeuALsTU1VNf5FF?cluster=devnet
  - v2 buffer `BKvTgYa9vGA8YJzoRM7okPzas99Hy5YkPAsJRPdQSYpK` (authority = vault signer)
  - **upgrade_program 340,002 CU / 1,166 B**: https://explorer.solana.com/tx/5QKoDdWXq5e3n7nn6MjNUxs83f1Joa8WkQ46BC4PJL2sgtmRC98xaXhFvsU53b2pt1tYDcBtPw5HMRb3hZvNjWuh?cluster=devnet
  - ping -> "beacon v2": https://explorer.solana.com/tx/3Bn3TAdbCCgpDZYkMbVVcACCBKxoHNhnF2t8RFX8CoSxzAUhKkaKSwHyX4ZYvXhxZEkP73AZ5Bh6TbLskkSc7RRw?cluster=devnet
- litesvm CU / legacy tx size (with a 450k compute-budget ix):

| Instruction | CU | Tx bytes (of 1,232) |
| --- | ---: | ---: |
| register_authority | 12,348 | 417 |
| upgrade_program (spill = owner) | 345,305 | 1,166 |
| set_program_authority | 338,954 | 1,100 |
| mint_to | 324,356 to 335,773 | 1,074 |
| set_mint_authority | 323,678 | 1,067 |
| transfer_sol | 331,949 | 1,041 |
| transfer_token | 335,323 | 1,107 |

- Every action fits a legacy tx; no staging account and no tx v1 needed. Largest is upgrade_program, 66 B headroom.
- SDK compute limit: max ~351k observed + 30 percent = ~450k. The test helper and devnet driver use 450,000.

## Measured numbers (Prompt 2, devnet)
- Candado program: `Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd` — https://explorer.solana.com/address/Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd?cluster=devnet (build: `cargo build-sbf --arch v3 --tools-version v1.56`, 252 KB)
- create_vault: 101,395 CU, tx 1,194 B (no compute-budget ix). Devnet tx: https://explorer.solana.com/tx/2wqsPrdSTsWmrLGK9BqqUK4r2ent9exBspGWjv49ZzXqQt3Q2Y3Sv4p13yTt4eRFWS28KbR5Y5p8e5YfLs4SicKr?cluster=devnet
- activate_vault: 327,259 CU (devnet) / 327,658 (litesvm), tx 934 B. Devnet tx: https://explorer.solana.com/tx/3A3x29xkQrUiJsBb4gM8n8HU8Z5BWN4r32YEzSSwvcybFYT2ya8bMDZ3LUxYGstgnxTS6uMqnVmw52XFUMFQCD57?cluster=devnet
- Devnet smoke: vault https://explorer.solana.com/address/B79w7b6fppY3zmuQ78JH5RVUp2D9AmPHzgZjXb3RrRsV?cluster=devnet ended Active, nonce 1. A bit-flipped sig was rejected with BadFalconSignature. The message was built independently in JS (not Rust) and signed with falcon512-js, so Rust program, Rust test builder and JS builder agree on MESSAGE_FORMAT v1.
- Vault account: 1,229 B allocated.
- Fixed message vectors (Rust test vs independent Python) match: docs/message-vectors.json.

## Measured numbers (Prompt 1, devnet, 2026-12-07)
- Program (spike, Anchor 1.2.2, `--arch v3`, platform-tools v1.56): `Bb4u2nf91cDUJiSwYd3g3fms3MjqfRCb8grSZcdci6sC` — https://explorer.solana.com/address/Bb4u2nf91cDUJiSwYd3g3fms3MjqfRCb8grSZcdci6sC?cluster=devnet
- Signature format: verifier needs exactly 666 bytes, header 0x39, zero-padded tail. Both pqcrypto-falcon and falcon512-js emit variable-length compressed sigs (648-662 B); the SDK/CLI MUST zero-pad to 666.
- Cross-tests (zero failures): pqcrypto-falcon 1000 fresh-key sigs verified by solana_falcon512 on host; falcon512-js 1000 sigs verified on host. Negative checks all rejected: bit-flipped and wrong-message variants (1000 each for pqcrypto, 1000 each for JS). NIST KAT vectors NOT run.
- verify CU over 20 devnet simulations (157-byte message): min 316,125 / max 326,350 (includes ~14.3k Anchor/account overhead, measured via early-fail path). With platform-tools v1.54: 321,936-332,594. Crate README claims ~175k; ours is about 1.8x that (see Known issues). SDK budget: ~326k + 30 percent = ~425k CU.
- store_key CU: 95,025. Tx size 1,182 B (50 B headroom, legacy). Tx: https://explorer.solana.com/tx/2zKh1V1rcyzaVjmcKwTbfrX2VYh7onUhB3SG6b2hWMVrf1snKe2gf7U1r1Z6RioUpmyLbjdNsP9EfKnMJZVhtbyU?cluster=devnet
- verify tx size: 1,079 B (4 accounts + compute budget ix + 157 B message in data; the real program rebuilds the message so it is not sent). Good verify tx: https://explorer.solana.com/tx/29L5FsiJDu2XFQM4YEA3yE5Bdt8qkqqmDMqT5atdnkL7ViySKtPqeD1FZancY4XnY9ftJJNQ5VA7aZGWZGcenFcn?cluster=devnet
- Synthetic worst case (10 accounts + program + compute budget ix + 666 sig + 16 B args): 1,198 B, headroom 34 B of 1,232. Fits, barely.
- Rejections (simulated): one flipped bit -> BadFalconSignature (6000); signature over a different message -> BadFalconSignature (6000).
- Transaction v1 (SIMD-0385, 4,096 B): NOT usable from our JS stack today. @solana/web3.js 1.x is legacy/v0 only; web3.js 3.2.1 and @solana/kit 8.6.0 (latest) show no v1 transaction support in their published types; only 8.7.0 canary builds exist (not evaluated). Not tested on devnet.

## Known issues
- Scanner: Squads v3, SPL Governance and other multisig programs aren't decoded (shown as Unknown with the programs listed). Squads v3 is common on mainnet (Phoenix, Meteora DLMM), so decoding it is a candidate stretch item.
- Scanner: PDA resolution reads recent transactions. On the public RPCs that is slow and rate-limited (20 s budget; the report says how many weren't checked). A PDA with no recent history stays Unknown. The API should use a paid RPC.
- Public devnet RPC returns 403 for `getProgramAccounts` on the token programs, so devnet wallet scans can't list mints there (the report says so). Upgradeable-loader listing works.
- api/: cache and rate limit are in memory per instance. Mainnet scan responses were verified through the local dev server and the earlier Vercel deployment. Set `MAINNET_RPC_URL` server-side for a dedicated RPC provider.
- Devnet runs the Prompt 4 build. The Prompt 3 demo vault `Dx1mZGYX…` no longer deserializes and is abandoned. Beacon `B9kBRym3…` was released from it first, back to the devnet key. Vaults created from Prompt 5 on use the current layout.
- stage_falcon_key, like create_vault, must be sent WITHOUT a compute-budget ix (1,179 B; with one it is 1,219 B).
- Vault fields after `pending_recovery` shift by 73 B while a recovery is pending (Borsh Option). Clients must Borsh-decode, not read fixed offsets past `recovery_delay_secs`.
- A thief holding only the Falcon key can restart recovery every time the owner cancels (griefing; cancel costs only a fee). The owner's fix is to rotate the Falcon key (owner + Falcon). Goes in THREAT_MODEL.md.
- Spill must be the owner key in practice: a separate spill account adds 32 B and leaves only 34 B of headroom for upgrade_program.
- Authority records are informational: actions don't require them and set_*_authority doesn't close them. Scanner/UI must read live authorities from the chain.
- The old Prompt 2–4 demo Falcon key is still an UNENCRYPTED file at ~/.config/candado/devnet-demo.falcon.json (outside the repo). It only controls the abandoned vault, nothing uses it any more, and it can be deleted. The CLI writes encrypted key files only (mode 600, default ~/.config/candado/falcon.key.json).
- `candado scan` is a basic program/mint authority check. The real scanner (wallet mode, Token-2022 extensions, Squads, score) is Prompt 6.
- The CLI's `--without-falcon` uses simulation. The browser's **Try without Falcon** submits a deliberately invalid devnet signature. The SDK regression test covers the transaction error returned by web3.js and preserves its explorer receipt.
- Public devnet RPC rate limits: `solana program deploy --use-rpc` crawled for over 20 min and was killed. The default TPU path worked in a few minutes. Failed deploys leave buffers holding SOL; recover with `solana program close --buffers` (that recovered ~2.3 SOL on 2026-12-07).
- On devnet so far (Prompt 5 integration run): mint_to, transfer_sol, upgrade_program, set_program_authority (Prompt 4 release) and all recovery instructions. Covered by litesvm only: transfer_token, set_mint_authority, rotate_owner, Falcon key rotation.
- Tried `opt-level = "z"` to shrink the program: only 8 percent smaller and +5 to 10k CU per action, so reverted.
- Layout note: Anchor workspace is `program/` with the crate at `program/programs/candado/` (not `program/src`), tests are a separate crate `program/tests` (needs stable Rust: litesvm 0.18 requires rustc 1.97+, the SBF toolchain is 1.89).
- create_vault tx is 1,194 B (38 B headroom): it must be sent WITHOUT a compute-budget ix (needs ~101k CU, under the 200k default). Any new field in create_vault args could break this.
- Vault key is passed as `Vec<u8>` (Borsh length prefix + 897 B), not `[u8; 897]`: a by-value array overflowed the 4 KiB SBF stack frame. `prepare_pubkey_into` is `#[inline(never)]` for the same reason.
- Replaying the exact same signed tx in simulation returns AlreadyProcessed, not StaleNonce; StaleNonce is covered by the litesvm test with a fresh tx.
- RESOLVED (overflow checks in the verifier crate, see Done). Was: Verify costs ~320k CU, not the ~175k the crate documents. Unexplained: tried platform-tools v1.54 and v1.56 (small gain), Anchor overhead only ~14k. Try cargo-build-sbf 4.2.0 / a raw program before relying on it; not blocking (fits a 400k limit).
- sBPF: devnet rejected v0/v1/v2 builds ("sbpf_version ... not enabled"); only `--arch v3` deploys. Always build with `--arch v3`.
- Tx headroom at 10 accounts is only 34 B. Actions with more accounts need a v0 tx + address lookup table or a stage_signature account.
- The spike key PDA cannot be closed (no close ix). Throwaway.

## Decisions
- Prompt 6, score: points Locked 100 / Immutable 100 / Partly exposed 50 / Unknown 25 / Exposed 0. Weighted mean, critical authorities (upgrade, mint, permanent delegate) ×3. Squads v4 is downgraded to Exposed when threshold = 1 or an Ed25519 config authority exists (it can change members alone). An inactive Candado vault counts as Unknown, not locked.
- Prompt 6, PDA identification: derive-and-compare against keys from recent transactions (Candado signer, Squads v4 vault indexes 0–7), then require the account to be owned by that program and decode. The scanner never names a "likely" controller; it lists the programs seen.
- Prompt 6, single-key wording: "may be protected off-chain (HSM, MPC), but onchain one Ed25519 signature is enough". Factual and neutral for issuers whose keys are custodied.
- Prompt 6, Token-2022 decoded by hand from the token-2022 interface source (no @solana/spl-token dependency, browser bundle stays small). Checked against `spl-token display` on PYUSD.
- Prompt 6, API: Web-standard handler (runs on Vercel, Cloudflare or Node). Mainnet only; devnet scans run in the browser. `.ts` imports with Node 24 type stripping, so there's no build step for api/.
- Prompt 5, JS Falcon: falcon512-js 2.0.2 (Emscripten build of the reference Falcon C code), loaded from `falcon/falcon.min.js`. `loadFalcon({ wasmBinary, locateFile })` lets the browser app hand over the WASM itself.
  - Cross-tested on every SDK test run: the Rust `pqcrypto-falcon` tool verifies 200 JS signatures.
  - Signatures are zero-padded to 666 B (the onchain format).
- Prompt 5, key files: scrypt N=2^16, r=8, p=1 (~64 MiB) -> AES-256-GCM, 12-byte nonce. The Falcon public key is the AAD, so swapping the public key in the file fails decryption. Passphrase minimum 8 characters, NFKC-normalized.
  - The CLI reads the passphrase from a hidden prompt or `CANDADO_PASSPHRASE` (for scripts).
  - Key files are written with mode 600 (dir 700), by default outside the repo. `.gitignore` also covers `*.key.json` / `*.falcon.json` in case one is saved inside it.
- Prompt 5, compute budget: per-action limits = measured max + ~30% (sdk/src/constants.ts). create_vault and stage_falcon_key get NO compute-budget ix (tx size), as in Prompt 4. No priority fee (devnet).
- Prompt 5, spill account for upgrades = owner (tx size, see Known issues).
- Prompt 5, `lock program` / `lock mint` put SetAuthority + register_authority in ONE tx, so an authority is never held by the vault signer unrecorded.
- Prompt 5, the mainnet refusal has two layers: the CLI rejects any URL containing "mainnet", and the SDK's `assertDevnet` checks the genesis hash before any send.
- Prompt 5, removed scripts/devnet-demo.cjs and its package.json: superseded by the CLI, and its create_vault encoding was the Prompt 3 one.
- Prompt 4: key rotation is THREE txs, not two (CLAUDE.md says two): stage_falcon_key (owner; 897-byte key, no Falcon) -> rotate_falcon_key (owner + old key approves sha256(new key)) -> activate_rotated_key (owner + new key, proof of possession). A 897-byte key and a 666-byte signature don't fit in one legacy tx. Staging resets approval, so the old key always approves the exact key that gets activated.
- Prompt 4: both rotation signatures use action ROTATE_FALCON with a phase byte (00 approve, 01 possession) in args, so neither can stand in for the other.
- Prompt 4: init_recovery args_hash covers new_owner and the vault only, not the fee payer (anyone may submit). It consumes a nonce and fails with RecoveryAlreadyPending while one is pending.
- Prompt 4: cancel_recovery is owner (Ed25519) only, no Falcon; action byte 10 CANCEL_RECOVERY stays reserved. complete_recovery changes the owner only; the Falcon key stays (PendingRecovery.new_falcon_hash is always None for now).
- Prompt 4: dual-signed actions and rotations stay allowed while a recovery is pending (per CLAUDE.md); the owner can also cancel.
- Prompt 4: demo flag is a `create_vault` arg stored as `Vault.demo` (last field). demo = true lowers the minimum delay to 60 s; otherwise 3600 s. Emitted in VaultCreated.
- 2026-12-07: user confirmed the Prompt 2 decisions (12-byte zero-padded domain tag, genesis hash constant behind the `devnet` feature, explicit nonce argument).
- Prompt 3: AuthorityRecord seeds are [b"asset", vault, asset, [kind]]. The kind byte is added to the CLAUDE.md seeds so one mint can register both its mint and freeze authority.
- Prompt 3: args_hash keys are all instruction accounts in order, except sysvars, the system program and the loader (fixed by address constraints). The token program IS hashed (Token vs Token-2022). Full table in docs/MESSAGE_FORMAT.md.
- Prompt 3: set_program_authority takes `make_immutable: bool` plus an optional `new_authority` account. Exactly one must be given (else ImmutableFlagMismatch). set_mint_authority allows None (fixed supply / no freeze) because args_hash binds it.
- Prompt 3: buffer-authority rule: the loader requires buffer authority == programdata upgrade authority == signer. The buffer is written by the payer key and then handed to the vault signer PDA (scripts/beacon-write-buffer.sh). Only Candado can use it after that.
- Prompt 3: a failed CPI after a valid Falcon check reverts the whole tx, so the nonce is not consumed (tested).
- Prompt 3: New errors are appended to CandadoError so earlier error numbers stay stable.
- Prompt 2: domain tag is `Candado_V1` + 2 NUL bytes (12 B). The spec text `"Candado_V1\0"` is 11 B but total must be 157 = 12 B tag. Documented in MESSAGE_FORMAT.md.
- Prompt 2: cluster genesis hash is a hard-coded constant behind cargo feature `devnet` (default); no feature = compile error. Passing it in or storing it per vault adds no protection.
- Prompt 2: Falcon-checked instructions take an explicit `nonce` argument, compared with vault.nonce BEFORE other checks. That is how a replayed signature yields `StaleNonce` instead of an opaque `BadFalconSignature`. Order: nonce, status, expiry, signature, then nonce += 1.
- Prompt 2: INIT args_hash = sha256(owner || vault) (no args; accounts in instruction order).
- Prompt 2: Min recovery delay 3600 s enforced in create_vault now; the `demo` flag (down to 60 s) is added in Prompt 4.
- Prompt 2: vault PDA seeds are not re-checked after creation (account is program-owned with the Vault discriminator); the creator is not stored, so owner rotation cannot orphan the seeds.
- **Prompt 1 decision: GO (as designed), with caveats.** Onchain Falcon-512 verify works on devnet with keys/signatures from two independent signers; a flipped bit and a wrong message are rejected. Caveats: 666-byte zero-padding required; ~326k CU (request ~425k); legacy tx headroom 34 B at 10 accounts, so use lookup tables / a staging account only if an action needs more. Awaiting user confirmation before Prompt 2.
- 2026-12-07: Scaffold done before 9 Dec at user's explicit instruction; scaffold contains no product code.
- Deadline conflict: build-prompts.md says 10:00pm Lagos (header) vs 6pm Lagos (Prompt 10 heading). Planning against 6pm Lagos until confirmed.
- Renamed CLAUDE (1).md -> CLAUDE.md and build-prompts (2).md -> build-prompts.md.
- Naming: lowercase `candado` / `@candado/sdk` everywhere (npm requires lowercase).
