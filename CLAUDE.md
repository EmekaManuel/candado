# Candado — project spec

**One line:** Candado puts a quantum-safe second lock on the keys that control whole protocols: program upgrade authorities, mint authorities and treasuries. Every sensitive action needs the existing Ed25519 key **and** a Falcon-512 signature verified onchain, and a Falcon-only recovery path with a time delay keeps control if Ed25519 is ever broken.

**Hackathon:** Quantum Solana. Build window 9–16 Dec 2026. Submissions close **Wed 16 Dec, 4:00pm ET = 10:00pm Lagos**. Judging question: "would this help Solana get ready for quantum computers?" Judges look for a real problem, a working end-to-end demo, sound cryptography, and quality of execution. Everything in this repo must be built during the hackathon (open-source components are fine if credited).

## The problem

Solana's post-quantum plan protects user accounts through backup keys registered with a recovery-key native program (target Q1 2027 on mainnet) and Ed25519-PoKoS proofs. The keys that control protocols are a bigger target: one stolen upgrade authority lets an attacker rewrite a program and drain every user. Most upgrade and mint authorities today are a single Ed25519 key, or a multisig whose members are all Ed25519 keys. Teams don't know which of theirs are exposed, and have no way to add a quantum-safe factor today.

Candado does three things:
1. **Scan:** show which authorities a program, mint or wallet depends on, and how quantum-exposed each is.
2. **Lock:** move an authority into a Candado vault, where actions require Ed25519 + Falcon-512.
3. **Recover:** if Ed25519 breaks, the Falcon key alone can take control after a public time delay.

Candado complements Solana’s planned native recovery keys. It applies an established two-signature pattern to native upgrade authority through the upgradeable loader, and adds a delayed Falcon-only recovery path. Single-key authorities can adopt it without setting up a multisig. Squads overlap and possible composition are described in [the threat model](docs/THREAT_MODEL.md).

## Non-negotiables

- **Reuse Falcon implementations.** Blueshift’s unaudited `solana_falcon512` verifies onchain. Rust verification tests use PQClean through `pqcrypto-falcon`. The SDK uses the Falcon reference C implementation through `falcon512-js` WebAssembly after passing the Prompt 1 cross-test. [Credits](CREDITS.md)
- **Domain-separated, replay-proof messages.** Every Falcon-signed message uses the exact format below. Falcon signatures are non-deterministic: never dedupe by signature, always by nonce.
- **Devnet only.** Scanner may read mainnet (read-only). No mainnet transactions, ever. Scripts refuse to run against mainnet.
- **Secrets:** Falcon secret keys and Solana keypairs never in the repo. `.env.example` with blanks only. RPC keys only server-side.
- **Honesty:** README states: unaudited, devnet, depends on an unaudited verifier, complementary to the native recovery program. Every claim in README/video must be backed by code and a test.
- **Show what's new:** this is a new project; all code dated from 9 Dec.

## Repo layout

```
program/   Anchor program "Candado" (vault), tests
sdk/       TypeScript SDK (@Candado/sdk): message builder, Falcon signer wrapper, instruction builders, scanner
cli/       TypeScript CLI (Candado): keygen, init, lock, upgrade, mint, transfer, recover, scan
app/       Web app (Vite + React + Solana wallet adapter): Scan → Lock → Use → Recover, dashboard
api/       Tiny serverless proxy for mainnet RPC reads (scanner), key server-side only
demo/      Demo target program "beacon" (v1 shows "v1", v2 shows "v2") used to show upgrades
docs/      THREAT_MODEL.md, MESSAGE_FORMAT.md, screenshots, demo script
```

Pin toolchain versions in PROGRESS.md on day 1 (Rust, Solana CLI/Agave, Anchor, Node).

## Cryptography

| Item | Choice |
| --- | --- |
| PQ scheme | Falcon-512 (FN-DSA), compressed signatures (header `0x39`, 666 bytes), 897-byte public keys |
| Onchain verify | `solana_falcon512::Falcon512Signature::verify_with_prepared` against a **prepared** pubkey (1024 bytes, u16 NTT coefficients) stored in the vault account. ~173k–183k CU; request a 400k CU limit per action tx |
| Prepared key | Computed onchain at vault creation with `try_prepare_pubkey()`, copied into an aligned buffer (do not rely on unaligned zero-copy) |
| Proof of possession | Vault activation requires a Falcon signature over an `INIT` message, so nobody can register a key they don't hold or a garbage key |
| Ed25519 factor | The vault's `owner` must sign the transaction (normal Solana signer) |
| Hash | SHA-256 for `args_hash` (sol_sha256 syscall onchain, @noble/hashes client-side) |

### Message format v1 (`docs/MESSAGE_FORMAT.md` must match the code byte for byte)

```
"Candado_V1\0\0"          12 bytes  domain tag
cluster_genesis_hash       32 bytes  (devnet genesis hash; stops cross-cluster replay)
Candado_program_id        32 bytes
vault                      32 bytes  vault PDA
action                      1 byte   enum: 0 INIT, 1 UPGRADE, 2 SET_PROGRAM_AUTHORITY, 3 MINT_TO,
                                     4 SET_MINT_AUTHORITY, 5 TRANSFER_SOL, 6 TRANSFER_TOKEN,
                                     7 ROTATE_FALCON, 8 ROTATE_OWNER, 9 INIT_RECOVERY, 10 CANCEL_RECOVERY
nonce                       8 bytes  u64 LE, must equal vault.nonce; incremented on success
expiry_slot                 8 bytes  u64 LE, tx rejected after this slot
args_hash                  32 bytes  sha256 of the canonical inputs || ordered account keys (MESSAGE_FORMAT.md)
```

Total 157 bytes. The program rebuilds this message from instruction data and accounts; the client never sends the message itself, only the signature.

## Program (`program/`, Anchor)

**Accounts**

- `Vault` PDA, seeds `[b"vault", owner_at_creation, vault_id u64]`: `owner: Pubkey`, `falcon_prepared: [u8; 1024]` (or `[u16; 512]`), `falcon_pubkey_hash: [u8; 32]` (sha256 of the 897-byte key, for display), `status: Pending | Active`, `nonce: u64`, `recovery_delay_secs: i64` (min 3600 on devnet demo allowed down to 60 with a `demo` flag noted in UI), `pending_recovery: Option<Recovery {new_owner, new_falcon_hash?, eta_unix}>`, `label: [u8; 32]`, `bump`.
- `Authority` record PDA, seeds `[b"asset", vault, asset_pubkey]`: kind (`ProgramUpgrade | MintAuthority | FreezeAuthority`), asset pubkey, registered_at.
- Vault signer PDA, seeds `[b"signer", vault]`: the address that actually holds authorities and treasury funds (keeps data account and signer separate).

**Instructions**

| Instruction | Signers / proof | Rule |
| --- | --- | --- |
| `create_vault(vault_id, falcon_pubkey[897], recovery_delay, label)` | owner | Stores prepared key, status Pending. Pubkey (897 B) is sent in its own tx because it won't fit with a signature in a legacy tx |
| `activate_vault(falcon_sig)` | owner + Falcon over `INIT` | Proof of possession. Status → Active. Nonce 0 → 1 |
| `register_authority(kind)` | owner | Checks on-chain that the asset's authority **already equals** the vault signer PDA (user moved it with loader `SetAuthority` / SPL `set_authority`); records it. No Falcon needed: it moves nothing |
| `upgrade_program(falcon_sig, expiry)` | owner + Falcon `UPGRADE` | CPI to BPF Upgradeable Loader `upgrade` with the vault signer PDA. The approval includes the buffer payload digest, program, ProgramData, buffer and spill address. |
| `set_program_authority(new, falcon_sig, expiry)` | owner + Falcon | Moves an upgrade authority out (or to `None` = immutable, explicit flag) |
| `mint_to(amount, falcon_sig, expiry)` | owner + Falcon | SPL Token / Token-2022 `mint_to` signed by vault signer |
| `set_mint_authority(kind, new, falcon_sig, expiry)` | owner + Falcon | Mint or freeze authority out of the vault |
| `transfer_sol(amount, to, falcon_sig, expiry)` / `transfer_token(...)` | owner + Falcon | Treasury use-case |
| `rotate_falcon_key` | owner + current Falcon authorize the staged key hash | Three transactions stage, authorize and activate the new key with proof of possession. |
| `rotate_owner(new_owner)` | owner + Falcon | |
| `init_recovery(new_owner, falcon_sig, expiry)` | **Falcon only** (any fee payer) | Sets `pending_recovery` with `eta = now + recovery_delay`. Emits an event |
| `cancel_recovery` | current owner before eta | Cancels the recovery and advances the authorization nonce |
| `complete_recovery` | anyone, at or after eta | Sets the new owner, clears the pending recovery, and advances the authorization nonce |

Dual-signed asset actions remain available while recovery is pending. Owner rotation and activation of a replacement Falcon key wait for recovery to resolve. The UI shows a warning during recovery. Every successful Falcon-verified action increments `nonce`. Recovery cancellation and completion also retire the previous authorization nonce. Emit events for every action and use named errors.

**Compute:** set the CU limit with ComputeBudget in the SDK (400k). Measure and record real numbers in PROGRESS.md.

**Transaction size:** legacy tx limit 1,232 bytes. A 666-byte signature + an upgrade's ~8 accounts fits; record measured sizes. If any action doesn't fit, use transaction v1 (SIMD-0385, up to 4,096 B) if our stack supports it, otherwise a `stage_signature` instruction writing the signature to a per-vault scratch account first. Record the decision.

## Threat model summary (full version in `docs/THREAT_MODEL.md`)

| Attacker has | Outcome |
| --- | --- |
| Ed25519 key only (classical theft or a future quantum break) | Cannot act: every action needs Falcon. Can cancel a recovery, but Solana's plan is to stop accepting broken schemes network-wide, which ends that power |
| Falcon key only | Cannot act directly. Can start a recovery; the owner sees the event and cancels within the delay |
| Both keys | Full control (same as any 2-of-2) |
| Replay of an old signature | Rejected: nonce, expiry slot, vault, program ID and cluster hash are all signed |
| Bug in verifier/program | Unaudited; devnet only; stated plainly |

Also note: the Falcon secret key is stored by the CLI in an encrypted file (scrypt + AES-256-GCM) outside the repo; the web app imports it per session and never persists it unencrypted. Production would use a hardware or MPC signer.

## Scanner (`sdk/scan`, used by CLI, app and API)

Input: a program ID, a mint, or a wallet address (mainnet or devnet).

- **Program:** read ProgramData; upgrade authority (option + pubkey at offset 13). Classify: `None` → "Immutable" (safe from takeover; can't be patched either); Candado vault signer → "Quantum-locked"; Squads v4 vault PDA → "Multisig of Ed25519 keys" (list members via the multisig account; still quantum-exposed, harder); on-curve key → "Single Ed25519 key"; other PDA → "Controlled by program X" (unknown).
- **Mint:** mint authority, freeze authority; for Token-2022, every extension authority we can decode (transfer fee config, permanent delegate, metadata update, close authority...).
- **Wallet:** programs it is upgrade authority of (`getProgramAccounts` on the upgradeable loader, memcmp offset 13), mints where it is mint/freeze authority (where the RPC allows), and a note that every Solana address is a public key, so the key is already exposed to a future quantum attacker.
- **Readiness score:** 0–100 per target with plain-English reasons: Candado-locked or immutable = full marks; single Ed25519 = 0 for that authority; Ed25519 multisig = partial. Show "what to do next" for each red item.

Present real mainnet results factually and neutrally; never call a named protocol "unsafe": say what the authority is and what that means.

## Web app (`app/`)

Four steps, one page each, matching the demo:
1. **Scan:** paste an address; cards per authority with status word + icon (never colour alone): Quantum-exposed / Partly exposed / Quantum-locked / Immutable; readiness score.
2. **Lock:** generate or import a Falcon key (warning + encrypted download), create + activate vault (two wallet approvals), move the chosen authority (wallet approves `SetAuthority`), register it. Re-scan shows green.
3. **Use:** upgrade the demo `beacon` program v1 → v2, or mint tokens: shows "Ed25519 ✓ + Falcon-512 ✓ verified onchain (≈180k CU)", explorer link. A "Try without Falcon" button sends the action with a bad/missing Falcon signature and shows the onchain rejection.
4. **Recover:** simulate a broken Ed25519 key: start recovery with Falcon only, watch the countdown (demo delay 60 s, labelled), complete it with a new owner. Show the owner's Cancel option.

Design: clean, serious, dark-first; one accent colour for "locked"; monospace for addresses; plain words; every screen has a one-line "What this means". Wallet: Solana wallet adapter (Phantom/Solflare/Backpack) on devnet.

## Demo target

`demo/beacon`: a tiny program whose `ping` instruction logs "beacon v1"; v2 logs "beacon v2". Deployed on devnet by us, with its upgrade authority first a single key (red in the scanner), then moved into Candado.

## Conventions

- Rust: `cargo fmt`, `clippy -D warnings`. TS strict. Small commits, clear messages.
- After every prompt: run tests, update PROGRESS.md (done / next / measured numbers / known issues), stop and report.
- Prefer the simplest design that passes the prompt's "done when". Record every cut in PROGRESS.md.
- Never weaken a check to make a test pass. If a security check blocks you, stop and explain.

## Out of scope

Mainnet deployment; ML-DSA/SLH-DSA (mention as future); integration with the native recovery-key program (not live; describe the planned bridge in README); hardware Falcon signers; Squads module (stretch only).
