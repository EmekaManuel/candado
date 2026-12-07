# Candado threat model

This review covers the local Prompt 8 program and its TypeScript signing path. Candado is a devnet prototype. The program and its onchain Falcon verifier are unaudited. The earlier devnet deployment has its prior behavior.

## What Candado protects

Candado moves a protocol authority to a program-derived vault signer. The signer can authorize a native upgradeable-loader CPI, mint or freeze authority changes, and supported treasury transfers. The vault controls when its signer can act. Assets controlled by other keys, token-program delegates, and powers retained by the underlying protocol remain outside that boundary.

Two-signature approval is an established pattern. Candado applies it at Solana’s native upgrade-authority boundary and pairs it with publicly delayed Falcon-only recovery. A protocol can move a single-key authority into a vault and keep its existing wallet. Setup requires no multisig.

Blueshift’s `solana_falcon512` verifies signatures onchain. PQClean supplies the Rust signer used for test fixtures and cross-checks. The SDK and browser use the Falcon reference C implementation compiled to WebAssembly through `falcon512-js`. Candado supplies the onchain policy, domain-separated signing format, authority CPIs, and recovery rules. [Cryptography credits](../CREDITS.md)

## Assets and trust boundaries

- **Protocol authority.** The vault signer may hold the right to upgrade executable code, mint supply, or change mint and freeze authorities. Follow the live authority on the asset. An authority record is historical registration metadata.
- **Treasury.** SOL belongs to the system-owned vault signer address. Token accounts under that signer have their own token-program rules. A delegate or Token-2022 permanent delegate can have separate spending power.
- **Signing keys.** The owner authorizes a transaction through Solana’s signer mechanism. The Falcon secret authorizes the exact message. The public key fingerprint supports review. Anyone can read the vault and pending recovery from chain data.
- **Control plane.** Solana consensus, the upgradeable loader, the allowed token programs, the deployed Candado binary, and the verifier form the onchain trust base. Anyone who controls the upgrade authority of Candado itself could change the policy its deployment enforces. Wallets, the SDK, the page serving the app, and RPC responses determine what the user sees and approves.

## What each actor can do

| Actor | Capabilities and limits |
| --- | --- |
| Classical thief with the owner’s key | Can exercise the owner’s approval, stage a replacement Falcon key, and cancel a pending recovery before its deadline. Protected upgrades, minting, transfers and key rotation still require the appropriate Falcon authorization. |
| Quantum attacker able to forge Ed25519 | Can exercise the owner’s Ed25519 permissions, including timely vetoes. The analysis assumes Falcon-512 remains sound. A quantum attacker can also compromise external dependencies that rely on Ed25519. |
| Thief with the Falcon key | Can start a recovery for a proposed owner. The proposal is public, and the current owner can cancel during the delay. If it completes, the thief can exercise both factors through the new owner and the stolen Falcon key. Repeated proposals can cause disruption even when the owner keeps cancelling. |
| Holder of both factors | Can authorize the vault’s actions. Protecting against simultaneous compromise requires independent custody of the two factors. |
| Malicious RPC | Can lie about account state, the next nonce, the slot, scan results, or a transaction receipt, and can withhold submissions. It can mislead an approver who trusts its display. By itself it cannot satisfy the onchain signer and Falcon checks. Use the local reviewed ELF digest for an upgrade approval. A digest learned solely from the RPC is only as reliable as that RPC for reviewing the code. |
| Compromised app, wallet or signing host | Can misrepresent the requested action to the user or steal secrets it handles. Browser Falcon keys exist in memory after import. An encrypted backup protects a file at rest. A compromised tab or signing runtime can access an unlocked key. |
| Observer holding a past authorization | A successful Falcon action advances the nonce. Recovery cancellation and completion also retire the current nonce. Expiry limits when a correctly scoped signature can be used. A fresh, valid and deliberately disclosed authorization can still be submitted by whoever satisfies the instruction’s other requirements. |

## Instruction review

| Instruction | Authorization and account checks |
| --- | --- |
| `create_vault` | The payer is a signer. Anchor initializes the canonical vault PDA from the creation owner and vault ID. The Falcon key must parse and the recovery delay must meet its minimum and permit a representable deadline at creation. The vault starts pending. |
| `activate_vault` | The current owner signs. INIT proves possession of the prepared Falcon key, binds the owner and vault, and activates once. |
| `register_authority` | The current owner signs against an active vault. Registration checks the live loader ProgramData link or initialized token mint authority. The record PDA binds the vault, asset and authority kind. This instruction never moves an authority. |
| `upgrade_program` | The current owner signs. The PDA seeds fix the vault signer, and the loader fixes the ProgramData relationship and upgrade authority. The Falcon message binds the program, ProgramData, buffer, spill recipient, and complete buffer payload digest. The CPI targets the built-in loader. |
| `set_program_authority` | The current owner and Falcon approve the program, canonical ProgramData, and proposed new authority. Making a program immutable requires the explicit flag and omission of the new authority. The loader checks the existing authority. |
| `mint_to` | Owner plus Falcon bind the amount, mint, destination, and token program. Anchor checks the destination’s mint and the program owners of both token accounts. The token program checks mint authority and supply arithmetic. |
| `set_mint_authority` | Owner plus Falcon bind the mint, token program, authority kind, and new key or revocation. The token program enforces the existing mint or freeze authority. |
| `transfer_sol` | Owner plus Falcon bind the source signer, destination and lamports. The System Program enforces the transfer and balance. |
| `transfer_token` | Owner plus Falcon bind the mint, source, destination, amount, and token program. The source authority must equal the vault signer. Both token accounts share the selected mint and token program. The checked token CPI uses the mint’s decimals. |
| `init_recovery` | Falcon authorizes the vault and replacement owner. A separate fee payer may submit. The program rejects a second pending recovery and computes the public deadline using the onchain clock. |
| `cancel_recovery` | The current owner can cancel strictly before the deadline. Cancellation clears the proposal and advances the nonce. |
| `complete_recovery` | Any payer can complete at or after the deadline. The instruction uses the target already stored in the vault, clears pending state, and advances the nonce. A second completion requires a new recovery. |
| `rotate_owner` | Owner and Falcon approve the exact replacement owner. The change waits for any pending recovery to resolve. Reserved addresses that cannot approve vault actions are rejected. |
| `stage_falcon_key` | The current owner prepares the new key in the canonical staged PDA. Restaging clears its approval. Staging leaves the effective key unchanged. |
| `rotate_falcon_key` | Current owner and current Falcon approve the exact staged key hash under the approval phase of the signing domain. |
| `activate_rotated_key` | Current owner and replacement Falcon prove possession of the approved staged key under the possession phase. Activation waits for pending recovery to resolve. Successful activation closes the staged account to the current owner. |

Anchor checks the Candado account owner and discriminator. A vault’s creation address remains stable across owner changes. The current owner is checked against vault state, and the signer PDA is checked against that vault address. Each asset CPI uses the fixed signer seeds and invokes the System Program, upgradeable loader, or one of the two allowlisted token programs. The program does not forward arbitrary CPI accounts. Failed instructions and CPIs roll back nonce changes, authority changes and account initialization under Solana transaction atomicity. Fees can still be charged.

The staged key and authority record have distinct PDA seeds. A staged key’s rent is returned to the current owner on activation. Vault and registration rent stays allocated, and registration records can outlive the live authority. A loader buffer already handed to the vault signer can retain rent if it is abandoned. The browser combines the handoff with the authorized upgrade, so a rejected upgrade also rolls back the handoff. The CLI buffer staging behavior still calls for operator care.

The genesis hash is a deployment domain configured at build time. The current binary does not discover the network’s actual genesis hash onchain. Operators must deploy the correct binary and program identity per cluster, and clients check the RPC’s reported genesis before writes. A hostile RPC can lie about that report. The fixed sysvars and system and loader programs are enforced by account checks. The selected token program is itself signed. [Message format](MESSAGE_FORMAT.md)

## Recovery trade-off

A recovery begins with a valid Falcon signature and a public onchain deadline. Before that instant the current owner can veto. From that instant completion is open to anyone and the veto has expired. Asset actions approved by both factors remain available while recovery is pending. Changes to the owner or effective Falcon key wait for the pending recovery to resolve. This preserves ordinary operations and gives the deadline a consistent meaning.

The veto helps when only Falcon has been stolen. An attacker who can forge the current owner’s signature can also veto repeatedly before the deadline, so Falcon possession alone does not guarantee successful recovery during an Ed25519 break. A network-wide transition that stops accepting forged old-Ed25519 approvals would remove that veto capability. Integration with Solana’s planned native recovery keys would still require a design and an audit. The current prototype uses its own public delay and does not depend on that future rollout.

The recovered owner receives the same Falcon key policy. If Falcon itself was exposed, treat recovery as a change of owner and rotate the Falcon key after completion. Keep the encrypted backup and passphrase independently available. Losing the Falcon key removes the ability to authorize protected actions as well as the Falcon-only recovery path.

## Squads overlap and composition

Post-quantum member signatures in Squads could cover treasuries already governed by those multisigs. Candado’s immediate use case is an existing single-key upgrade or mint authority whose team wants a second approval without deploying a multisig. Scanner fixtures contain both single-key and Squads authorities and do not establish an ecosystem-wide share. [Scanner scope](SCANNER.md)

A Squads vault PDA can be Candado’s owner. Squads supplies the owner approval through CPI (`vault_transaction_execute` signs for its vault PDA), Candado verifies the matching Falcon authorization, and the Candado signer invokes the target loader or token program. This was tested end to end on devnet on 7 Dec 2026 with a 2-of-3 multisig ([`scripts/squads/squads-owner-e2e.ts`](../scripts/squads/squads-owner-e2e.ts), [summary](evidence/squads-owner-e2e-devnet.json)):

- create, activate (Falcon proof of possession), register and upgrade all executed through Squads proposals; the upgrade is a three-level CPI (Squads → Candado → BPF loader) at 231,057 CU and 743 bytes;
- an execute with one of two approvals was refused by Squads (`InvalidProposalStatus`), and a fully approved proposal carrying an invalid Falcon signature was refused by Candado (`BadFalconSignature`), with the nonce unchanged;
- a Falcon-only recovery was started by an outside fee payer and cancelled by a Squads proposal.

Findings for anyone composing the two:

- **Transaction size.** Messages that carry the 897-byte Falcon key (`create_vault`) or a 666-byte signature exceed one transaction once wrapped in `vault_transaction_create`; Squads transaction buffers (`transaction_buffer_create`/`extend`, then `vault_transaction_create_from_buffer`) carry them.
- **Expiry.** A Falcon approval must outlive the proposal and approval round trips. The test used 1,500 slots (about 10 minutes); a real team needs an expiry matched to how long its signers take, and a new Falcon signature if it lapses. The nonce still binds the approval to one use.
- **Compute.** The compute limit is set on the outer execute transaction; compute-budget instructions inside the vault message do not apply.
- **Rent.** As owner, the Squads vault PDA pays Candado rent (vault and authority records), so it must hold SOL.
- **Recovery.** The Falcon-only path is unchanged. Cancelling needs a Squads proposal to pass within the delay, so the recovery delay must exceed the multisig’s realistic approval time.
- **Owner changes.** The program’s replacement-owner check allows third-party PDAs, so rotating or recovering ownership to a Squads vault is possible; it was not tested.
- **Out of scope here.** Squads time locks, spending limits and config changes, and the browser app’s owner forms (which expect a wallet address) were not tested with a Squads owner.

## Findings and fixes

| Severity | Finding | Fix | Regression coverage |
| --- | --- | --- | --- |
| Medium | Upgrade approval bound the buffer address. Code identity needed to be part of the approval. | The program validates the loader buffer and adds SHA-256 of its full payload to the signed preimage. The demo and CLI file path hash reviewed bytes locally. | `upgrade_buffer_digest_commits_to_entire_payload`, `binds the full loader payload digest without adding transaction bytes`, `beacon_single_key_to_candado_upgrade_v2` |
| Medium | Cancellation and completion overlapped at the recovery deadline, and key changes could compete with an active recovery. | Use a shared strict deadline. Require resolution before changing the owner or activating a replacement Falcon key. | `recovery_has_one_boundary_for_cancellation_and_completion`, `complete_before_eta_fails`, `key_changes_wait_for_recovery_resolution` |
| Low | Finalizing recovery left the authorization nonce unchanged. | Cancellation and completion advance the nonce. An exhausted nonce remains exhausted without blocking finalization. | `full_recovery_after_delay`, `owner_cancels_recovery`, `after_recovery_new_owner_acts_and_old_owner_cannot` |
| Low | Scripted recovery inputs could specify an overflowing deadline or an unusable owner. | Check deadline arithmetic during creation and recovery. Disallow reserved owner addresses while preserving third-party PDA owners. | `recovery_deadline_rejects_timestamp_overflow`, `owner_validation_excludes_reserved_addresses_and_allows_other_pdas` |
| Low | Client integer encoding could silently round or wrap an invalid input before signing. | Check the integer range and require a bigint beyond JavaScript’s safe integer range. | `encodes integer boundaries and rejects lossy values before signing` |
| Informational | The transfer example omitted the vault signer input. | Align the documented example and shared vectors with the program and SDK. | `fixed_vectors`, `generated_message_corpus_matches_sdk_digest`, SDK message vectors |

The tests compare 128 generated message encodings between Rust and TypeScript, verify rejection for every alternative value at each byte of a signed fixture, and check every pairwise swap in an ordered account fixture. They supplement the existing per-action checks for signature requirements, account binding, replay, and failed CPI rollback.

## Production requirements

- Commission independent audits of the onchain verifier, Candado’s program and its signing clients. Verify build provenance and the actual authority of the deployed Candado program. Exercise transfers involving SPL and Token-2022 extensions under supported policy.
- Keep Falcon signing in a separate hardware or multiparty signer with its own review display for approval type, network, program, vault, target accounts, amounts, expiry and upgrade payload digest. Protect, monitor and rehearse recovery with independent operators and backups.
- Test how Solana’s native recovery policy interacts with protocol authorities and the owner veto once it ships. Validate a program-owned approval path and the configuration and lifecycle of any separate governance layer.
- Build and deploy the program and clients together when adopting the new upgrade preimage. An earlier upgrade authorization does not authorize the hardened instruction. Test the coordinated upgrade on devnet before any production decision.
