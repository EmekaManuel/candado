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
- Prompt 4 recovery and rotation: init_recovery (Falcon only, any fee payer), cancel_recovery (owner), complete_recovery (anyone after eta), rotate_owner (owner + Falcon), stage_falcon_key / rotate_falcon_key / activate_rotated_key, demo flag. 11 recovery tests; full suite 67 litesvm + 4 unit tests green. Not deployed to devnet yet (deliberately, see Known issues).
- Prompt 3 actions: register_authority; upgrade_program, set_program_authority, mint_to, set_mint_authority, transfer_sol, transfer_token (all through verify_falcon, vault signer PDA CPIs); demo/beacon v1/v2; scripts/beacon-write-buffer.sh; scripts/devnet-demo.cjs (temporary devnet driver). 46 action tests + 10 vault tests + 4 unit tests green. Devnet: beacon locked to the vault, upgraded to v2 through Candado, ping logs "beacon v2".
- Prompt 2 vault core: program/programs/candado (Vault, message.rs, verify_falcon helper, create_vault, activate_vault); docs/MESSAGE_FORMAT.md + docs/message-vectors.json; 10 litesvm tests + 4 host unit tests green; deployed to devnet and smoke-tested with a JS (falcon512-js) signer. Spike program deleted (signer tool kept at program/signer).
- Prompt 1 Falcon spike (program/spike): store_key + verify on devnet, Rust + JS signers cross-tested. See Measured numbers and Decisions.
- Prompt 0 scaffold (repo layout, .gitignore, .env.example files, LICENSE, CREDITS.md).

## Next
- Prompt 5: SDK + CLI (+ redeploy the program to devnet and recreate the demo vault; see Known issues). Wait for user confirmation before starting.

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
- **Devnet runs the Prompt 3 build.** Prompt 4 changes the Vault layout (new `demo` field) and create_vault args (`demo: bool`). Existing devnet vaults (incl. demo vault Dx1mZGYX…, which holds beacon's upgrade authority) won't deserialize under the new build. Before redeploying: move beacon's authority out of the old vault (set_program_authority) or accept losing that demo state and recreate it (deploy a fresh beacon). scripts/devnet-demo.cjs still matches the deployed (Prompt 3) build.
- stage_falcon_key, like create_vault, must be sent WITHOUT a compute-budget ix (1,179 B; with one it is 1,219 B).
- Vault fields after `pending_recovery` shift by 73 B while a recovery is pending (Borsh Option). Clients must Borsh-decode, not read fixed offsets past `recovery_delay_secs`.
- A thief holding only the Falcon key can restart recovery every time the owner cancels (griefing; cancel costs only a fee). The owner's fix is to rotate the Falcon key (owner + Falcon). Goes in THREAT_MODEL.md.
- Spill must be the owner key in practice: a separate spill account adds 32 B and leaves only 34 B of headroom for upgrade_program.
- Authority records are informational: actions don't require them and set_*_authority doesn't close them. Scanner/UI must read live authorities from the chain.
- The devnet demo Falcon key is an UNENCRYPTED file at ~/.config/candado/devnet-demo.falcon.json (outside the repo). The Prompt 5 CLI replaces it with an encrypted key file.
- Public devnet RPC rate limits: `solana program deploy --use-rpc` crawled for over 20 min and was killed. The default TPU path worked in a few minutes. Failed deploys leave buffers holding SOL; recover with `solana program close --buffers` (that recovered ~2.3 SOL on 2026-12-07).
- Not tested on devnet yet: mint_to, set_mint_authority, transfer_sol, transfer_token, set_program_authority (only in litesvm). Prompt 5's integration script should cover them.
- Tried `opt-level = "z"` to shrink the program: only 8 percent smaller and +5 to 10k CU per action, so reverted.
- Layout note: Anchor workspace is `program/` with the crate at `program/programs/candado/` (not `program/src`), tests are a separate crate `program/tests` (needs stable Rust: litesvm 0.18 requires rustc 1.97+, the SBF toolchain is 1.89).
- create_vault tx is 1,194 B (38 B headroom): it must be sent WITHOUT a compute-budget ix (needs ~101k CU, under the 200k default). Any new field in create_vault args could break this.
- Vault key is passed as `Vec<u8>` (Borsh length prefix + 897 B), not `[u8; 897]`: a by-value array overflowed the 4 KiB SBF stack frame. `prepare_pubkey_into` is `#[inline(never)]` for the same reason.
- Replaying the exact same signed tx in simulation returns AlreadyProcessed, not StaleNonce; StaleNonce is covered by the litesvm test with a fresh tx.
- Devnet smoke script lives only in the scratchpad (not committed); the SDK integration script in Prompt 5 replaces it.
- Verify costs ~320k CU, not the ~175k the crate documents. Unexplained: tried platform-tools v1.54 and v1.56 (small gain), Anchor overhead only ~14k. Try cargo-build-sbf 4.2.0 / a raw program before relying on it; not blocking (fits a 400k limit).
- sBPF: devnet rejected v0/v1/v2 builds ("sbpf_version ... not enabled"); only `--arch v3` deploys. Always build with `--arch v3`.
- Tx headroom at 10 accounts is only 34 B. Actions with more accounts need a v0 tx + address lookup table or a stage_signature account.
- The spike key PDA cannot be closed (no close ix). Throwaway.

## Decisions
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
