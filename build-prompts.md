# candado — build plan and Claude Code prompts

**Hackathon:** Quantum Solana · build 9–16 Dec 2026 · submit by **Wed 16 Dec, 10:00pm Lagos (4pm ET)**
**Judging question:** would this help Solana get ready for quantum computers? Real problem · working end-to-end demo · sound cryptography · execution quality.

## Before you start (once, 9 Dec)

```bash
mkdir candado && cd candado && git init
# put CLAUDE.md and build-prompts.md in this folder
claude
```

Don't write code before 9 Dec: judges score only work built during the hackathon. Planning (these files) is fine.

## Schedule

| Day | Work | Prompt |
| --- | --- | --- |
| Wed 9 Dec | Setup + **Falcon spike (go / no-go)** | 0, 1 |
| Thu 10 Dec | Vault core: create, activate (proof of possession), message format, nonce | 2 |
| Fri 11 Dec | Actions (upgrade, authorities, mint, treasury) + recovery and rotation | 3, 4 |
| Sat 12 Dec | SDK + CLI + scanner | 5, 6 |
| Sun 13 Dec | Web app: Scan → Lock → Use → Recover | 7 |
| Mon 14 Dec | Security review, threat model, fuzz/negative tests | 8 |
| Tue 15 Dec | README, X post, demo video | 9 |
| Wed 16 Dec | Final audit, submit by 10pm Lagos | 10 |

**Cut order if behind:** Token-2022 extension scanning → treasury transfers → owner rotation → wallet scan mode. **Never cut:** onchain Falcon verify, the "try without Falcon" rejection, recovery with delay, the threat model, the tests.

**Every evening (10 min):** run the full demo path on devnet from a clean browser profile. If it breaks, fix that first.

---

## Prompt 0 — Kickoff (Wed 9 Dec)

```text
Read CLAUDE.md carefully. Don't write product code yet.

1. Summarise the project back to me in 5 bullets, and list anything in CLAUDE.md that is ambiguous or that you think is wrong, with your suggested fix.
2. Check my machine: Rust, Solana CLI (Agave), Anchor, Node, pnpm/npm, and a devnet keypair with SOL. Tell me exactly what to install or fund. Don't overwrite any existing key.
3. Scaffold the repo layout from CLAUDE.md (program/ sdk/ cli/ app/ api/ demo/ docs/), with .gitignore covering keypairs, .env, Falcon key files and build output, and .env.example files with blank values.
4. Create PROGRESS.md with: pinned tool versions, the day plan from build-prompts.md, and empty sections Done / Next / Measured numbers / Known issues / Decisions.
5. Add LICENSE (MIT) and a CREDITS.md listing solana_falcon512 (Blueshift, MIT, unaudited) and PQClean / pqcrypto-falcon.

Commit "chore: scaffold", stop and report.
```

## Prompt 1 — Falcon spike: go / no-go (Wed 9 Dec) — MOST IMPORTANT DAY

```text
Read CLAUDE.md and PROGRESS.md.

Goal: prove the cryptography works on devnet before building anything else. Read the solana_falcon512 README and source first (https://github.com/blueshift-gg/solana-falcon512) and tell me its exact API and encoding.

1. Minimal program (in program/spike, Anchor unless solana_falcon512 forces raw/pinocchio; explain): instruction `store_key(pubkey[897])` writes the prepared key (try_prepare_pubkey, copied into an aligned buffer) to a PDA; instruction `verify(sig, msg)` calls verify_with_prepared and fails with a named error if false. Log compute units used.
2. Signer: generate a Falcon-512 keypair and sign with pqcrypto-falcon (Rust host tool in program/spike/signer). Confirm signatures are compressed 0x39 and 666 bytes as the verifier expects (pad/convert only if the library documents how).
3. JS signer for the SDK and web app: find an option that produces signatures the onchain verifier accepts. Try, in order: (a) a WASM build of PQClean falcon-512 "clean"; (b) an established npm package that implements Falcon-512 with compressed signatures. For whichever you pick: cross-test 1,000 signatures from JS verified by solana_falcon512 on the host, and 1,000 from pqcrypto-falcon, plus the NIST KAT vectors if the library ships them. Zero failures required. Never write Falcon signing code yourself.
4. On devnet: deploy the spike, store a key, verify a good signature, reject a bad one (one flipped bit) and a signature over a different message. Record in PROGRESS.md: CUs (min/max over 20 runs), transaction sizes for store_key and verify, and explorer links.
5. Check that a 666-byte signature plus ~10 account keys fits in a legacy transaction (1,232 B). Record the measured size and headroom. Check whether our JS stack can send transaction v1 (SIMD-0385); record the answer.

Decision at the end, written in PROGRESS.md: GO (as designed) / GO with staging account / FALLBACK. Do not continue to Prompt 2 until I confirm. Commit, stop and report.
```

## Prompt 2 — Vault core (Thu 10 Dec)

```text
Read CLAUDE.md and PROGRESS.md (use the spike's measured numbers and decisions).

Build the candado program core in program/ (move what's useful from the spike; delete the spike program after).

1. Accounts: Vault, vault signer PDA, as in CLAUDE.md.
2. Message format v1 exactly as CLAUDE.md: write it once in Rust (program/src/message.rs) and document it byte for byte in docs/MESSAGE_FORMAT.md with a worked example (hex). Add a host test with fixed vectors; the SDK will reuse these vectors.
3. Instructions: create_vault (stores prepared key + sha256 of the raw key, status Pending), activate_vault (Falcon signature over INIT = proof of possession; status Active; nonce 1).
4. A single internal helper `verify_falcon(vault, action, args_hash, expiry, sig)` used by every Falcon-checked instruction: checks status, expiry slot vs Clock, rebuilds the message with the current nonce and the cluster genesis hash (decide how the program learns the genesis hash: hard-code per cluster behind a feature flag or pass it and compare; explain and record), verifies, then increments nonce.
5. Tests (litesvm or solana-program-test, whichever is fastest with our Anchor version), all using real Falcon signatures from the signer tool:
   - create + activate happy path
   - activate with a signature from a different Falcon key → BadFalconSignature
   - activate twice → error
   - replay of the INIT signature after activation → StaleNonce
   - expired → Expired
   - wrong cluster hash or wrong vault in message → BadFalconSignature

Done when all tests pass and the program deploys to devnet. Record CUs and program ID. Commit, update PROGRESS.md, stop and report.
```

## Prompt 3 — Actions: upgrades, authorities, mint, treasury (Fri 11 Dec, morning)

```text
Read CLAUDE.md and PROGRESS.md.

1. demo/beacon: a tiny program whose `ping` logs "beacon v1"; prepare a v2 that logs "beacon v2". Deploy v1 to devnet with a normal key as upgrade authority. Script: scripts/beacon-write-buffer.sh writes the v2 buffer (buffer authority must be the vault signer PDA so the upgrade CPI is valid; explain the buffer-authority rule you followed).
2. register_authority(kind): verify on-chain that the asset's current authority equals the vault signer PDA (ProgramData upgrade authority, or mint/freeze authority on SPL Token and Token-2022), then create the Authority record. No Falcon needed.
3. Falcon + owner actions, each through verify_falcon with an args_hash covering canonical args and every account key in order:
   - upgrade_program: CPI to the upgradeable loader `upgrade` signed by the vault signer PDA
   - set_program_authority (to a new key, or to None with an explicit `make_immutable` flag)
   - mint_to, set_mint_authority (mint or freeze)
   - transfer_sol, transfer_token (from the vault signer PDA)
4. Tests for every action: happy path; missing owner signature; bad Falcon signature; Falcon signature for a different action; same action but a swapped account (e.g. different buffer or destination) → must fail because args_hash differs; replayed signature → StaleNonce.
5. On devnet: move beacon's upgrade authority to the vault signer, register it, upgrade to v2 through candado, call ping and show "beacon v2" in logs. Record the tx links and CUs.

Done when tests pass and the devnet beacon upgrade works. Commit, update PROGRESS.md, stop and report.
```

## Prompt 4 — Recovery and rotation (Fri 11 Dec, afternoon)

```text
Read CLAUDE.md and PROGRESS.md.

1. init_recovery(new_owner): Falcon-only (no owner signature; any fee payer). Sets pending_recovery with eta = now + recovery_delay_secs. Emits RecoveryStarted {vault, new_owner, eta}.
2. cancel_recovery: owner signature only. Emits RecoveryCancelled.
3. complete_recovery: anyone, only after eta; owner := new_owner; clears pending. Emits RecoveryCompleted.
4. rotate_falcon_key: owner + old Falcon over ROTATE_FALCON including sha256 of the new key; stores the new key as staged; then activate_rotated_key with a proof-of-possession signature from the new key. rotate_owner(new_owner): owner + Falcon.
5. Demo flag: allow recovery_delay as low as 60 s only when the vault is created with demo=true; store and expose the flag so the UI labels it. Otherwise minimum 3600 s.
6. Tests: full recovery after delay; complete before eta fails; owner cancels; recovery by a non-Falcon signer fails; after recovery the new owner + same Falcon key can act and the old owner can't; key rotation end to end; old Falcon key rejected after rotation.

Commit, update PROGRESS.md, stop and report.
```

## Prompt 5 — SDK and CLI (Sat 12 Dec, morning)

```text
Read CLAUDE.md, PROGRESS.md and docs/MESSAGE_FORMAT.md.

1. sdk/ (@candado/sdk, TypeScript, works in Node and browser):
   - buildMessage(...) matching the Rust vectors exactly (reuse the fixed test vectors; the test must fail if one byte differs)
   - Falcon signer wrapper using the JS signer chosen in Prompt 1 (keygen, sign, export/import of encrypted key files: scrypt + AES-256-GCM)
   - instruction builders for every program instruction, each adding a ComputeBudget limit (from measured CUs + 30% margin)
   - high-level flows: createAndActivateVault, lockProgram (SetAuthority + register), upgradeProgram, mintTo, transferSol, startRecovery, cancelRecovery, completeRecovery
2. cli/ (candado): keygen, vault create, vault show, lock program|mint, upgrade, mint, transfer, recover start|cancel|complete, scan. Reads the Solana keypair path and the encrypted Falcon key path; prompts for the passphrase; refuses mainnet.
3. Integration test script: from a fresh devnet wallet, run the whole flow via the CLI (create vault, lock beacon, upgrade, try without Falcon → rejected, recovery with demo delay).

Done when the integration script passes end to end on devnet. Commit, update PROGRESS.md, stop and report.
```

## Prompt 6 — Scanner and readiness score (Sat 12 Dec, afternoon)

```text
Read CLAUDE.md and PROGRESS.md.

1. sdk/scan: implement the scanner exactly as CLAUDE.md "Scanner" describes, for program IDs, mints (SPL Token + Token-2022 extension authorities you can decode) and wallets. Detect candado vault signers and Squads v4 vault PDAs (read the official Squads v4 program ID and account layout from their repo/docs; don't guess) and list multisig members.
2. Readiness score per target with plain-English reasons and a "what to do next" line per item. Status words + icons: Quantum-exposed, Partly exposed (Ed25519 multisig), Quantum-locked, Immutable, Unknown (controlled by another program).
3. api/: a tiny serverless endpoint (Vercel or Cloudflare) that runs the scanner against mainnet using an RPC URL from server env; 60 s cache; rate limit. Devnet scans run from the browser.
4. Test fixtures: record real mainnet account data for a handful of well-known programs and mints (single key, Squads multisig, immutable) and unit-test the classifier against them. Present results neutrally.
5. CLI: candado scan <address> [--mainnet].

Commit, update PROGRESS.md, stop and report with a table of what the scanner says about the fixtures.
```

## Prompt 7 — Web app (Sun 13 Dec)

```text
Read CLAUDE.md and PROGRESS.md.

Build app/ (Vite + React + TypeScript + Solana wallet adapter, devnet) with the four steps in CLAUDE.md "Web app": Scan, Lock, Use, Recover, plus a vault page (owner, Falcon key fingerprint, nonce, recovery status, registered authorities, event history).

1. Scan: address input (program / mint / wallet, auto-detected), mainnet or devnet toggle, authority cards and readiness score. Include a "Try the demo program" button pre-filled with beacon.
2. Lock: Falcon key generate/import (clear warning; encrypted download; key held in memory only for the session), create + activate vault, move authority, register; re-scan turns the card green with an animation.
3. Use: upgrade beacon v1 → v2 (show the log line changing), mint to a test mint. Show "Ed25519 ✓ + Falcon-512 ✓ verified onchain" with CU count and explorer link. "Try without Falcon" sends a tampered signature and shows the program's rejection message.
4. Recover: banner "Simulate: your Ed25519 key is broken". Start recovery with Falcon only, show the live countdown (demo delay, labelled), Cancel option for the owner, Complete when ready, new owner shown.
5. Design: dark-first, calm and serious; one accent colour for "locked"; status always word + icon; monospace addresses with copy buttons; each screen has a one-line "What this means" in plain English. Mobile-friendly.
6. Deploy to Vercel; put the URL in PROGRESS.md.

Done when the whole flow works in a fresh browser profile with Phantom or Solflare on devnet. Commit, update PROGRESS.md, stop and report with screenshots.
```

## Prompt 8 — Security review and threat model (Mon 14 Dec)

```text
Read CLAUDE.md, PROGRESS.md, docs/MESSAGE_FORMAT.md and all program code.

Act as a hostile auditor. Do not add features.

1. Review every instruction for: missing signer checks, missing owner/PDA/seed checks, account substitution (e.g. passing a different ProgramData, buffer, mint or token program), args_hash not covering an account the action uses, nonce handling on failure paths, expiry handling, integer overflow, recovery race conditions (action during pending recovery, cancel after eta, complete twice), rent/close issues, and CPI privilege escalation via the vault signer PDA.
2. Write a failing test for each issue you find, then fix it. List findings as a table: severity, description, fix, test name.
3. Add property/fuzz tests for message building (Rust vs TS vectors) and for "any single-byte change to the signed message or any account swap fails".
4. Write docs/THREAT_MODEL.md: assets, actors (classical thief, quantum attacker, Falcon-key thief, malicious RPC), what each can and can't do, the cancel-recovery trade-off and why Solana's network-wide plan resolves it, trust assumptions (unaudited solana_falcon512, PQClean signer, client key storage), and what a production version needs (audit, hardware/MPC Falcon signer, integration with the native recovery-key program when it ships).

Commit, update PROGRESS.md, stop and report.
```

## Prompt 9 — README, X post, demo video (Tue 15 Dec)

```text
Read CLAUDE.md, PROGRESS.md and docs/.

1. README.md, in this order:
   - One-line pitch: "candado puts a quantum-safe second lock on the keys that control Solana protocols."
   - Links: live app, demo video (VIDEO_LINK_TODO), X post (X_LINK_TODO), program ID on devnet explorer.
   - The problem in 4 sentences (protocol keys vs user keys; Solana's plan timeline; why upgrade authorities matter).
   - How it works: Scan → Lock → Use → Recover, with screenshots.
   - Cryptography: Falcon-512 via solana_falcon512 (prepared key, measured CUs, tx sizes), signer library, message format link, proof of possession, replay protection.
   - "How it fits Solana's post-quantum plan": complements the native recovery-key program and Ed25519-PoKoS; what changes when those ship.
   - Try it in 5 minutes (devnet, wallet, steps) and CLI quick start.
   - Tests table (counts per package, what they cover) and the security review findings table.
   - Limitations, plainly: unaudited program and verifier, devnet only, client-side key storage, Falcon only (ML-DSA/SLH-DSA future).
   - "Built during the hackathon": everything in this repo, first commit 9 Dec; credits for open-source components.
2. docs/x-post.md: a launch post under 280 characters plus a 4-tweet thread draft, tagging @solana (check which accounts the hackathon page asks for; don't invent handles).
3. docs/demo-script.md: a 2:30 video script, scene by scene with captions: (1) scan a real mainnet program: single key, quantum-exposed; (2) lock beacon in candado live; (3) upgrade with both signatures: success, CU count; (4) try without Falcon: rejected onchain; (5) simulate broken Ed25519: Falcon-only recovery with countdown; (6) closing line and links.
4. docs/submission.md: answers for the submission form (description including "what we built during the hackathon", links, team).

Show me the README top section and stop.
```

## Prompt 10 — Final audit and submit (Wed 16 Dec, by 6pm Lagos)

```text
Read CLAUDE.md, PROGRESS.md, README.md and docs/.

Act as the strictest judge for "would this help Solana get ready for quantum computers?". From a clean clone and a fresh browser profile:
1. Run every test suite; run the CLI integration script on devnet; run the full web demo path. Pass/fail table.
2. Check: no secrets in the repo history (scan with gitleaks or similar), .env.example blank, mainnet guard works, README claims each backed by code/tests, credits present, every link resolves (fill VIDEO_LINK_TODO and X_LINK_TODO with the links I give you).
3. Check the cryptography claims: measured CUs and tx sizes in README match PROGRESS.md; MESSAGE_FORMAT.md matches code vectors.
4. Fix anything that fails (no new features). Then give me the exact text and links to paste into the submission form, and remind me the X post link must be in the project description.
```

---

## Useful prompts when stuck

- **Bug:** "This fails: [paste error]. Find the root cause before changing code, explain it in two sentences, fix it, and re-run the tests."
- **Off track:** "Stop. Re-read CLAUDE.md and PROGRESS.md, tell me where we've drifted, and propose the smallest path back."
- **Behind:** "We're behind. Read the cut order in build-prompts.md and PROGRESS.md and tell me what to cut to submit on time."
- **Crypto doubt:** "Before changing anything about signatures or the message format, explain the change, why it's sound, and which tests prove it."
