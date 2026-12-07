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
- Prompt 1 Falcon spike (program/spike): store_key + verify on devnet, Rust + JS signers cross-tested. See Measured numbers and Decisions.
- Prompt 0 scaffold (repo layout, .gitignore, .env.example files, LICENSE, CREDITS.md).

## Next
- Await user confirmation of the Prompt 1 decision, then Prompt 2 (vault core). Do NOT start it before confirmation.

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
- Verify costs ~320k CU, not the ~175k the crate documents. Unexplained: tried platform-tools v1.54 and v1.56 (small gain), Anchor overhead only ~14k. Try cargo-build-sbf 4.2.0 / a raw program before relying on it; not blocking (fits a 400k limit).
- sBPF: devnet rejected v0/v1/v2 builds ("sbpf_version ... not enabled"); only `--arch v3` deploys. Always build with `--arch v3`.
- Tx headroom at 10 accounts is only 34 B. Actions with more accounts need a v0 tx + address lookup table or a stage_signature account.
- The spike key PDA cannot be closed (no close ix). Throwaway.

## Decisions
- **Prompt 1 decision: GO (as designed), with caveats.** Onchain Falcon-512 verify works on devnet with keys/signatures from two independent signers; a flipped bit and a wrong message are rejected. Caveats: 666-byte zero-padding required; ~326k CU (request ~425k); legacy tx headroom 34 B at 10 accounts, so use lookup tables / a staging account only if an action needs more. Awaiting user confirmation before Prompt 2.
- 2026-12-07: Scaffold done before 9 Dec at user's explicit instruction; scaffold contains no product code.
- Deadline conflict: build-prompts.md says 10:00pm Lagos (header) vs 6pm Lagos (Prompt 10 heading). Planning against 6pm Lagos until confirmed.
- Renamed CLAUDE (1).md -> CLAUDE.md and build-prompts (2).md -> build-prompts.md.
- Naming: lowercase `candado` / `@candado/sdk` everywhere (npm requires lowercase).
