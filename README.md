# Candado

**A second, post-quantum lock on the keys that can rewrite Solana programs, mint tokens and move treasuries.**

Candado is a Solana program, plus a TypeScript SDK, CLI, scanner and web app. It holds a protocol's authority (a program's upgrade authority, a token's mint or freeze authority, or treasury funds) in a vault. Every use of that authority needs two signatures: the owner's normal Ed25519 wallet signature, and a **Falcon-512** signature (a NIST-selected post-quantum, lattice-based signature, also called FN-DSA) that the program verifies onchain. If Ed25519 is ever broken, the Falcon key alone can move the vault to a new owner after a public delay.

**Status: runs on Solana devnet with test SOL only. Unaudited, and it depends on an unaudited onchain Falcon verifier.** The scanner reads mainnet but never sends a transaction there. Candado complements Solana's planned native recovery-key program for user accounts; it does not replace it.

| | |
|---|---|
| Live demo | [candado-two.vercel.app](https://candado-two.vercel.app) (devnet; connect a wallet set to devnet) · [Mainnet scan API](https://candado-two.vercel.app/api/scan?address=MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr) |
| Demo video | TODO(demo video URL) |
| Proof | [Every action on devnet](#every-action-on-devnet-8-dec-2026) · [Live web app run](#live-web-app-8-dec-2026) · [Upgrade with both keys](https://explorer.solana.com/tx/ofGMYMCNW4hKNtmHjBcwG13LgBHZk5pdr41cYgxrUKprSUQTp8s8M2LEbwZi9G8qH6DGiWzKJrMWwcb5B5AdGyB?cluster=devnet) · [Squads 2-of-3 + Falcon upgrade](https://explorer.solana.com/tx/4hMykXpMhNPewMozAa3EfyKAv7q6pzHsSqf5dTJ24cdxHgnFus3hY432dcuyxBqsvrkodVWLK4twNdU4zB9uWGKG?cluster=devnet) · [Refused without Falcon](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet) · [Program on devnet](https://explorer.solana.com/address/Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd?cluster=devnet) |
| SDK | [`@candado/sdk` on npm](https://www.npmjs.com/package/@candado/sdk) |
| Docs | [Threat model](docs/THREAT_MODEL.md) · [Message format](docs/MESSAGE_FORMAT.md) · [Scanner](docs/SCANNER.md) |
| Launch post | TODO(X post URL) |

**Hackathon:** Quantum Solana. **Track:** Wallets and accounts (a vault that also requires a post-quantum signature), with the scanner (Readiness) and the npm SDK (Developer tools) as supporting work. See [Track mapping](#track-and-judging-mapping).

**Contents:** [Problem](#the-problem) · [Result](#headline-result) · [What it does](#what-it-does) · [Check it yourself](#check-it-yourself) · [How it works](#how-it-works) · [Track mapping](#track-and-judging-mapping) · [Proof](#proof) · [Run it](#run-it) · [Status](#status-what-is-real-and-what-is-not-yet) · [Limitations](#limitations) · [Disclosure](#disclosure)

**Judging?** Start at [Check it yourself](#check-it-yourself). It needs no keys and no funds.

## The problem

Solana's post-quantum plan protects user accounts with backup recovery keys. The keys that control whole protocols are a bigger target, and most are a single Ed25519 key or a multisig of Ed25519 keys. One forged signature from an upgrade authority replaces a program's code for every user. Every Solana address is a public key, so a future quantum computer able to break Ed25519 could derive the private key from it.

Our scanner fixtures, a small recorded sample and not a survey, show what this looks like on mainnet:
- one program upgradeable by a single key;
- two programs held by Squads v4 multisigs whose members are all Ed25519 keys;
- a Token-2022 stablecoin whose freeze authority, permanent delegate and eight other extension authorities sit on one key.

See [`sdk/test/scan.test.ts`](sdk/test/scan.test.ts). Teams have no way today to add a quantum-safe factor to those keys.

## Headline result

On 7 Dec 2026 we ran the full flow on devnet against the current (hardened) program. A demo program, `beacon`, started on a single Ed25519 upgrade key. Its authority moved into a Candado vault in one transaction. It was then upgraded from v1 to v2 with the owner's wallet **and** a Falcon-512 signature verified onchain: **211,250 compute units (CU) in a 1,166-byte transaction** ([tx](https://explorer.solana.com/tx/ofGMYMCNW4hKNtmHjBcwG13LgBHZk5pdr41cYgxrUKprSUQTp8s8M2LEbwZi9G8qH6DGiWzKJrMWwcb5B5AdGyB?cluster=devnet)). Afterwards the program logs `beacon v2` ([tx](https://explorer.solana.com/tx/DcpSMjhdV8M1eEe2V5nvWpQhbKBeMDtbXoWjVoo5udo2scUJkr4YttFbmYTJA8X6MLyqG5wuonzWKsPHM8PJSTz?cluster=devnet)).

The same flow also runs with a **Squads v4 2-of-3 multisig as the vault owner**: the upgrade needed two member approvals *and* the Falcon signature ([tx](https://explorer.solana.com/tx/4hMykXpMhNPewMozAa3EfyKAv7q6pzHsSqf5dTJ24cdxHgnFus3hY432dcuyxBqsvrkodVWLK4twNdU4zB9uWGKG?cluster=devnet)), and a fully approved proposal with a bad Falcon signature failed onchain ([tx](https://explorer.solana.com/tx/4UAMTBnWiVjEBDEEDenENYveNfnQc4fu6YPSxMNxtpeZTVooSN82pGgTD1jUs8JFvCVEcQiJ5cFj7aL5mmqUXMfv?cluster=devnet)). See [Squads](#squads-v4-as-the-owner).

From the same vault, a transfer signed by the owner's wallet without a valid Falcon signature failed onchain with `BadFalconSignature` ([tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet)).

On 8 Dec 2026 we ran **every one of the program's actions on devnet** with the published SDK's compute limits ([table](#every-action-on-devnet-8-dec-2026)). We also ran **the live web app end to end in a browser**: lock a mint and a program, an onchain refusal of "Try without Falcon", then mint, upgrade and transfer with both keys, and a Falcon-only recovery ([table](#live-web-app-8-dec-2026)). Each Falcon-checked action costs **183–220k CU**.

Reproduce it:
- end to end on devnet: [`scripts/integration-devnet.sh`](scripts/integration-devnet.sh) (needs a funded devnet keypair);
- every action: [`scripts/squads/all-actions-devnet.ts`](scripts/squads/all-actions-devnet.ts); Squads owner: [`scripts/squads/squads-owner-e2e.ts`](scripts/squads/squads-owner-e2e.ts); live web app: [`scripts/browser/live-e2e.mjs`](scripts/browser/live-e2e.mjs);
- offline: the LiteSVM test `beacon_single_key_to_candado_upgrade_v2` in [`program/tests/tests/actions.rs`](program/tests/tests/actions.rs).

## What it does

| Who | What they can do | Code |
|---|---|---|
| Protocol team | Move a program's upgrade authority into a vault, then upgrade only with wallet + Falcon-512 | [`actions.rs`](program/programs/candado/src/actions.rs) |
| Token issuer | Lock a mint or freeze authority; mint only with both signatures | [`actions.rs`](program/programs/candado/src/actions.rs) |
| Treasury | Hold SOL and SPL tokens at the vault signer; send only with both signatures | [`actions.rs`](program/programs/candado/src/actions.rs) |
| Owner whose Ed25519 key is broken or lost | Start recovery with the Falcon key alone; it completes after a public delay | [`recovery.rs`](program/programs/candado/src/recovery.rs) |
| Owner whose Falcon key is stolen | Cancel a recovery they didn't start, before its deadline | [`recovery.rs`](program/programs/candado/src/recovery.rs) |
| Anyone | Scan a program, mint or wallet on mainnet or devnet and get a readiness score | [`sdk/src/scan`](sdk/src/scan) |
| Developers | `npm i @candado/sdk`: message builder, Falcon signer, key files, flows, scanner | [`sdk/`](sdk) |

## Check it yourself

About five minutes. No keys, no funds. You need `curl`; step 2b also uses the Solana CLI.

**1. A live result.** Our mainnet scan API classifies a real program (Memo v2) and a Squads v4 multisig (Drift):

```sh
curl -s "https://candado-two.vercel.app/api/scan?address=MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr" | grep -oE '"(label|score)":[^,]*'
# "score":100
# "label":"Immutable"
curl -s "https://candado-two.vercel.app/api/scan?address=dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH" | grep -oE '"(score|threshold|label)":[^,]*' | head -3
# "score":50
# "threshold":4
# "label":"Partly exposed"
```

**2. Don't trust our site.** Ask Solana devnet directly who controls the upgraded `beacon` program:

```sh
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["4wmGbWmJaBTpCoZEFy8VhBwfePLJp6MiTrtN1MueYWre",{"encoding":"jsonParsed","dataSlice":{"offset":0,"length":0}}]}' | grep -o '"authority":"[^"]*"'
# "authority":"GBBqzjM8DR9S6389tNfUSqrpppP6D9wqt1jzaYi6rjN2"
```

That address is `4wmG…` (beacon `4YVt8t8x…yf6j`'s ProgramData). Check that it is the Candado vault's signer, a program-derived address (PDA: an address with no private key that only the Candado program can sign for):

```sh
solana find-program-derived-address Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd string:signer pubkey:FAqS5ip3KZqgCCg9FrULstDRkeCeJx9DaZs2zKzMcvfm
# GBBqzjM8DR9S6389tNfUSqrpppP6D9wqt1jzaYi6rjN2 ...
```

So the only way to upgrade `beacon` is through the Candado program. Open the [upgrade transaction](https://explorer.solana.com/tx/ofGMYMCNW4hKNtmHjBcwG13LgBHZk5pdr41cYgxrUKprSUQTp8s8M2LEbwZi9G8qH6DGiWzKJrMWwcb5B5AdGyB?cluster=devnet) to see the Candado instruction invoke the loader's upgrade.

**3. Watch it refuse.** Real devnet transactions that failed onchain on 7–8 Dec 2026:

| Attempt | Program log | Check |
|---|---|---|
| Owner's wallet signs, Falcon signature missing | `Error Code: BadFalconSignature. Error Number: 6000. Error Message: Falcon signature did not verify.` | [tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet) |
| The former owner's key, after a Falcon recovery moved the vault | `Error Code: NotOwner. Error Number: 6009. Error Message: Caller is not the vault owner.` | [tx](https://explorer.solana.com/tx/49PxJjNGBeQnX5nNVzQXjRz6Ej6QpRSnsyrTFuZ19U4Bqe2ppkz7N1KuEiEsT7mscSDnZ872ynQ8v86MmumxSGgz?cluster=devnet) |
| A Squads 2-of-3 multisig approves an upgrade, Falcon signature invalid | `Error Code: BadFalconSignature. Error Number: 6000.` (Candado, inside Squads `vault_transaction_execute`) | [tx](https://explorer.solana.com/tx/4UAMTBnWiVjEBDEEDenENYveNfnQc4fu6YPSxMNxtpeZTVooSN82pGgTD1jUs8JFvCVEcQiJ5cFj7aL5mmqUXMfv?cluster=devnet) |
| The web app's "Try without Falcon" button on a beacon upgrade (live site, 8 Dec) | `Custom(6000)` = `BadFalconSignature`, 25,461 CU | [tx](https://explorer.solana.com/tx/4uKioVhJTFH2gXWFVL8m6duryT2nJkyPnyFYomMn4jvFUCYAFL457mhimk7Jtcmv3KYdHRz7VH5nL27BXHt9NWdk?cluster=devnet) |
| The web app's "Try without Falcon" button (live site, mint) | `Custom(6000)` = `BadFalconSignature`, 27,026 CU | [tx](https://explorer.solana.com/tx/5Vyn5CkoncoJchXjfZVgd2WFhVUjUmHQxRQCeTSVAM17J2gVMmpFTP1A2PDdvuD9nYi2B6dRwVxoMiqFAPqoe1e4?cluster=devnet) |

**4. Run the tests offline** (Node 24 and pnpm 10; no network after install):

```sh
git clone https://github.com/EmekaManuel/candado && cd candado
pnpm install                          # workspace: sdk, cli, api, app
pnpm --filter @candado/sdk build      # api tests import the built SDK
pnpm test                             # sdk + api test suites
```

You should see `Tests  43 passed | 1 skipped (44)` for the SDK and `Tests  6 passed (6)` for the API. The skipped test cross-checks 200 SDK signatures with the Rust verifier; it runs once the Rust signer is built (see [Run it](#run-it)), giving `Tests  44 passed (44)`. The 23 scanner tests replay real recorded mainnet and devnet data from [`sdk/test/fixtures`](sdk/test/fixtures).

## How it works

```
 owner wallet (Ed25519) ---- signs the transaction ------------+
 Falcon-512 key -------- signs a 157-byte action message ------+
                                                               v
                                      Candado program (devnet)
                                      1. signer == vault.owner
                                      2. nonce, status, expiry slot
                                      3. rebuild message, verify Falcon
                                         (solana_falcon512)
                                                               |
                          CPI signed by the vault signer PDA   v
                BPF loader upgrade | SPL mint_to | SOL/token transfer
```

1. **Scan.** The scanner reads who holds each authority and classifies it: single Ed25519 key, Squads v4 multisig, Candado vault, no authority, or another program. [`sdk/src/scan`](sdk/src/scan), [docs](docs/SCANNER.md)
2. **Create and activate a vault.** The owner registers a Falcon-512 public key (897 bytes, in its own transaction). Activation needs a Falcon signature over an `INIT` message, which proves the owner holds the key. [`lib.rs`](program/programs/candado/src/lib.rs)
3. **Lock.** In one transaction, the owner hands the authority to the vault signer PDA (the loader's or SPL Token's `SetAuthority`), and Candado records it after checking the live authority onchain. [`register.rs`](program/programs/candado/src/register.rs)
4. **Use.** The client signs a 157-byte message:
   - the `Candado_V1` domain tag and the devnet genesis hash;
   - the program ID and the vault;
   - the action, the vault's nonce and an expiry slot;
   - a SHA-256 hash of the action's arguments and every account it touches. For upgrades this includes a digest of the whole new program buffer.

   The program rebuilds the message from the instruction and verifies the signature with Blueshift's `solana_falcon512`. It then acts through a CPI (cross-program invocation) signed by the vault signer. Each success increments the nonce, so no signature can be replayed. [`message.rs`](program/programs/candado/src/message.rs), [`falcon.rs`](program/programs/candado/src/falcon.rs), [format spec](docs/MESSAGE_FORMAT.md)
5. **Recover.** `init_recovery` needs only a Falcon signature and sets a public deadline (minimum 1 hour; 60 s for vaults flagged `demo`). Until the deadline the owner can cancel; after it anyone can complete. [`recovery.rs`](program/programs/candado/src/recovery.rs)

The trade-offs are in the [threat model](docs/THREAT_MODEL.md#what-each-actor-can-do). For example, during a real Ed25519 break an attacker could also cancel recoveries ([Recovery trade-off](docs/THREAT_MODEL.md#recovery-trade-off)).

## Track and judging mapping

### Wallets and accounts (primary)

| Requirement (brief's words) | Evidence | Code |
|---|---|---|
| "smart wallets and multisigs that also require a post-quantum signature" | Vault actions need owner Ed25519 + Falcon-512 verified onchain: [upgrade](https://explorer.solana.com/tx/ofGMYMCNW4hKNtmHjBcwG13LgBHZk5pdr41cYgxrUKprSUQTp8s8M2LEbwZi9G8qH6DGiWzKJrMWwcb5B5AdGyB?cluster=devnet), [mint](https://explorer.solana.com/tx/26Ea1J16ZGxpYyEB8wTqMtr8XeQ4u7pLtwEctEwuRkj6WkT1h72nLmqSR6B3NfMLmK2xn8cSDLbNPUkaX5SbK6ff?cluster=devnet), [transfer](https://explorer.solana.com/tx/3rhDFN6UFpyQpsncN5aVJpAioN9H8h9Rc7HFJtZ6FWeLnTATgoKgJPE6APW35qRqyhRu4AmPYmHaDCdS8z9g47GW?cluster=devnet); with a [Squads 2-of-3 owner](https://explorer.solana.com/tx/4hMykXpMhNPewMozAa3EfyKAv7q6pzHsSqf5dTJ24cdxHgnFus3hY432dcuyxBqsvrkodVWLK4twNdU4zB9uWGKG?cluster=devnet); [every action](#every-action-on-devnet-8-dec-2026) | [`actions.rs`](program/programs/candado/src/actions.rs) |
| Negative: Ed25519 alone can't act | `BadFalconSignature` onchain ([tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet)); test `bad_falcon_signature` per action | [`actions.rs` tests](program/tests/tests/actions.rs) |
| "post-quantum signatures in wallets" | Falcon-512 key generation and signing built into the web app (WASM), with an encrypted backup file (scrypt + AES-256-GCM); live at [candado-two.vercel.app](https://candado-two.vercel.app) and [verified in a browser](#live-web-app-8-dec-2026) | [`app/src/Lock.tsx`](app/src/Lock.tsx), [`sdk/src/keyfile.ts`](sdk/src/keyfile.ts) |

### Readiness (supporting)

| Requirement (brief's words) | Evidence | Code |
|---|---|---|
| "scanners and dashboards that show where apps, programs and infrastructure rely on cryptography that will need replacing" | Live mainnet scan API (step 1 above); 14 recorded mainnet/devnet targets with readiness scores ([table](PROGRESS.md)); Token-2022 output matches `spl-token display` field by field | [`sdk/src/scan`](sdk/src/scan), [`api/`](api) |

### Developer tools (supporting)

| Requirement (brief's words) | Evidence | Code |
|---|---|---|
| "SDKs, libraries and examples for using post-quantum cryptography on Solana" | [`@candado/sdk`](https://www.npmjs.com/package/@candado/sdk) 0.1.1 on npm; a clean install signs 666-byte Falcon signatures that verify; byte-exact message spec with Rust/TS vectors | [`sdk/`](sdk), [`docs/MESSAGE_FORMAT.md`](docs/MESSAGE_FORMAT.md) |

### Judging criteria

| Criterion | Evidence |
|---|---|
| Real problem | Single-key and all-Ed25519 authorities in [recorded mainnet fixtures](sdk/test/scan.test.ts) |
| Working end-to-end demo | [`scripts/integration-devnet.sh`](scripts/integration-devnet.sh) passed from a fresh wallet on 7 and 8 Dec 2026; every step is in [Proof](#proof). All 17 action types ran on devnet ([table](#every-action-on-devnet-8-dec-2026)). The live web app's Lock → Use (mint, upgrade, transfer) → Recover flow passed in headless Chrome ([`scripts/browser/live-e2e.mjs`](scripts/browser/live-e2e.mjs)); a Squads v4 owner passed end to end ([`scripts/squads`](scripts/squads)) |
| Sound cryptography | Falcon is not hand-rolled: verify with Blueshift `solana_falcon512`, sign with the Falcon reference code (WASM) cross-checked against PQClean. Domain-separated, nonce-bound messages. The verifier rejects all 40,035 one-byte changes to a signed message (`verifier_rejects_every_single_byte_change_to_a_signed_message`) |
| Quality of execution | 69 LiteSVM + 9 host + 1 fixture tests in Rust, 44 SDK + 6 API tests; [threat model](docs/THREAT_MODEL.md) with findings and fixes |

## Proof

All on Solana devnet, 7 Dec 2026, against the current program build (456,272 bytes, sha256 `1fdb7e65…806265`; `solana program dump` matches the local build byte for byte, [deploy tx](https://explorer.solana.com/tx/5dTJzcP9SQZYSSkt9LTEELJovnNTxP71JFzedq5Gu6Hc7yh5nhotm4zQVVNxoZetxX5SFFHZFGiHXoLctLx1f3dG?cluster=devnet)).

| What | Result | Check it |
|---|---|---|
| Create vault (Falcon key registered) | 57,712 CU, 1,195 B | [tx](https://explorer.solana.com/tx/2Ws1GvkPkqudKo1N8JB7yMB2vfaWijiwpRWYGArvncyU42SuT4yGwPAouZKHJ1VdvjXxHcTQE6YBDjFGHs5oHeid?cluster=devnet) |
| Activate (Falcon proof of possession) | 193,475 CU, 934 B | [tx](https://explorer.solana.com/tx/36F3JAFJY6CkKbqjqkZptLPybRWRaqJJ8yGp5MWkW7K5vAnTdM5zNygT1BRv4sDVoKpf4WAoxdGs9ottm7K6UJwT?cluster=devnet) |
| Lock beacon's upgrade authority | 14,753 CU, 459 B | [tx](https://explorer.solana.com/tx/2SaUiXYVFwNNwi8dQo2Fgy7ZP2FnsUv6ahdiRNyDeZeo9HHH8g8mUPFe5KLY6Lni1dmkGBNCTz3xNJbReZFsxu4H?cluster=devnet) |
| Upgrade beacon v1 → v2 (both keys) | 211,250 CU, 1,166 B | [tx](https://explorer.solana.com/tx/ofGMYMCNW4hKNtmHjBcwG13LgBHZk5pdr41cYgxrUKprSUQTp8s8M2LEbwZi9G8qH6DGiWzKJrMWwcb5B5AdGyB?cluster=devnet) |
| Beacon now logs `beacon v2` | ping | [tx](https://explorer.solana.com/tx/DcpSMjhdV8M1eEe2V5nvWpQhbKBeMDtbXoWjVoo5udo2scUJkr4YttFbmYTJA8X6MLyqG5wuonzWKsPHM8PJSTz?cluster=devnet) |
| Lock a test mint's authority | 10,994 CU, 457 B | [tx](https://explorer.solana.com/tx/2NiAvMp9Ub8Y9TgHn1yBrBAyrn1MPhsyb7suyRBWWjR3sJujZhxJETXF7aw2hxv4RptDZMPeBpChi6nrudpyfzra?cluster=devnet) |
| Mint 1,000 tokens (both keys) | 200,240 CU, 1,074 B | [tx](https://explorer.solana.com/tx/26Ea1J16ZGxpYyEB8wTqMtr8XeQ4u7pLtwEctEwuRkj6WkT1h72nLmqSR6B3NfMLmK2xn8cSDLbNPUkaX5SbK6ff?cluster=devnet) |
| Treasury sends 0.005 SOL (both keys) | 187,774 CU, 1,041 B | [tx](https://explorer.solana.com/tx/3rhDFN6UFpyQpsncN5aVJpAioN9H8h9Rc7HFJtZ6FWeLnTATgoKgJPE6APW35qRqyhRu4AmPYmHaDCdS8z9g47GW?cluster=devnet) |
| Recovery started with Falcon only | 185,641 CU, 966 B | [tx](https://explorer.solana.com/tx/3QpH1Yu7p8vfeZ7LbfFe63A8f7iPhHjBfEexmNvUbetCiRgdLsL2Yco5rtprXk3CsAGW9ELG7FDR556X4fpDpyS8?cluster=devnet) |
| Owner cancels it | 3,456 CU, 251 B | [tx](https://explorer.solana.com/tx/4bxPze5WcYMR7PXCAA46jhF2ckn1kDJ1goi73fb8mJRj95BnRf12F8HqiExzaPvnxBgq7RamhmY2fA3MoV7BMS13?cluster=devnet) |
| Recovery restarted | 195,391 CU, 966 B | [tx](https://explorer.solana.com/tx/SX3oR8zohPyDk5NjpJhBpXW61Utaa8wUJDnVCDoE7tznDmK2xihU8YWo6Rct8oC3VF9qXXcNeQGCL23npWudRib?cluster=devnet) |
| Completed after the 60 s demo delay | 3,476 CU, 251 B | [tx](https://explorer.solana.com/tx/2RisYiyEerBoHcMsPBux7a8XWphfxs14asDfDMiyGayhBfj9QvzBLGEjuGQ8G2AksBLJJf6m2Xz2Xe8xcAm7PvC2?cluster=devnet) |
| New owner + same Falcon key sends SOL | 188,069 CU, 1,041 B | [tx](https://explorer.solana.com/tx/3RkwXESqtXxJrsKLjYfHmU5U44a29bKqm79JjwaFUc2whsBHXcsKV73kvZRnSArLMwkG4skw8HEBRtyWYuiD4j4M?cluster=devnet) |

Vault `FAqS5ip3KZqgCCg9FrULstDRkeCeJx9DaZs2zKzMcvfm`, beacon `4YVt8t8xMZ64S5q3wMBoJKMh6PLf752QZ79YPPMSyf6j`, mint `FT6pHg7rQwRY29mmCeibBMj4Z1CXcMrRwJ2eMh1baxNF`. A Falcon-checked action costs about 186–211k CU in total; the Falcon verification inside it is about 184k (LiteSVM, `activate_vault`), close to the ~175k the verifier crate documents. Every action fits under the SDK's compute limits.

#### Why the CU figure dropped from ~320k

Earlier builds measured 317–343k CU per Falcon action. The cause was our build profile: the workspace sets `overflow-checks = true` for release, and that also applied to the `solana_falcon512` dependency, adding overflow checks to the arithmetic in its NTT and SHAKE256 inner loops (about 144k CU). [`program/Cargo.toml`](program/Cargo.toml) now builds only the verifier crate the way its authors build and benchmark it (`[profile.release.package.solana-falcon512] overflow-checks = false`); Candado's own code keeps overflow checks. The test `sbf_verifier_rejects_corrupted_signatures_and_messages` runs the SBF build against 384 corrupted signatures and 64 messages with a different expiry slot to show the verifier still rejects them all. The earlier 7 Dec run (vault `FFXJht7G…c1U5`, same flow at ~320k CU) remains on devnet.

### Every action on devnet (8 Dec 2026)

[`scripts/squads/all-actions-devnet.ts`](scripts/squads/all-actions-devnet.ts) runs each instruction once from a fresh owner, using the compute limits shipped in `@candado/sdk` 0.1.1 (devnet maximum + 30%). Vault `BjxYGmeTZS59duCJruLQmVQrXDp1e5edhQWuFMoUbnvX`, summary in [`docs/evidence/all-actions-devnet.json`](docs/evidence/all-actions-devnet.json).

| Action | Signed by | Cost | Check it |
|---|---|---|---|
| Create vault | owner | 60,712 CU, 1,195 B | [tx](https://explorer.solana.com/tx/4xiowBovetYMpcwyrVQPE8kNuffBXEFe3uxL7pikdFFjUhh43ThZH3GiZCnGzCZPbRktDGxFq3BHs35WzDcUKDx9?cluster=devnet) |
| Activate (Falcon proof of possession) | owner + Falcon | 183,318 CU, 934 B | [tx](https://explorer.solana.com/tx/4Kb1kew4AUaDzmzSJ33Z9eC8WpTRDRNasPWjcm7dAJu4xkAdtDJ8J4boMtvsNDJHuNWRsnsWFSJv7Y47aNnfpB5Z?cluster=devnet) |
| Lock + register a mint authority | owner | 10,994 CU, 457 B | [tx](https://explorer.solana.com/tx/2XY7LMDY3tdhMyhfBMacBHNejZ8HSiTuaU1pkMgUhZERyELem4nrfUhUCD7VzYgku2ZXsnUQDpY66spBLqxWJUbv?cluster=devnet) |
| Lock + register a freeze authority | owner | 10,992 CU, 457 B | [tx](https://explorer.solana.com/tx/SeGYjFYdu7byMSJhR8jVUs5eWwMWBBQYbizcvFANXJZZBXrNhWwegnF8Spajb7yD9Z221oaDVBCernxcMv6oPNH?cluster=devnet) |
| Mint to the treasury token account | owner + Falcon | 200,464 CU, 1,074 B | [tx](https://explorer.solana.com/tx/MPVyUz35U5sfnSbdvHqpdATMwwr4KDXR4pF47kNnGD8Nbac3X7fmyLfSzyX65o9Ugkzp8sQ7uGsVjoFkpswopZN?cluster=devnet) |
| Treasury sends SPL tokens | owner + Falcon | 190,501 CU, 1,107 B | [tx](https://explorer.solana.com/tx/2ki36eVdhgrr6GLYVLEMztMEv9Tp16WXeSZNYPCxUFhCrbBjpLYHGaocAWz3xsZMj9UKzKFu7dKbSBQpekd4uVJh?cluster=devnet) |
| Move the freeze authority out | owner + Falcon | 199,328 CU, 1,067 B | [tx](https://explorer.solana.com/tx/5bXwEy4NDe8QjhzPmQzcWAaj9ySdev2pjPkKKiJd6EGpqchv413gM8JwuDKn4wAUcbhjGbXP6bkD518SVfgceWvK?cluster=devnet) |
| Move the mint authority out | owner + Falcon | 189,282 CU, 1,067 B | [tx](https://explorer.solana.com/tx/5ER8EtC9nW6szMfY1v3pMuwdbeqjd6ypUUaj1ZrxxeavzB6cH9hZcXiUHfKTWV31mDgjr6itsDJmZVjzZkpXqJhJ?cluster=devnet) |
| Lock + register a program upgrade authority | owner | 16,253 CU, 459 B | [tx](https://explorer.solana.com/tx/33XHCpENpeMaLaKMehbXbtL1v6PWufmAafr8yq6oKbpo7F5Y1aMeh6Fes93yXc8Ni4wZfKCvW567x4JajA1QACsP?cluster=devnet) |
| Move the upgrade authority out | owner + Falcon | 207,415 CU, 1,068 B | [tx](https://explorer.solana.com/tx/3dQDe7x3i6JAwB6DpdZjPhzFyQFNtXD9mVW4Wzd7qEv6Cg8rPNEgBKxsjMqwnmAzESnUHiz7BGHLJ3JMwCpnLLZw?cluster=devnet) |
| Treasury sends SOL | owner + Falcon | 197,978 CU, 1,009 B | [tx](https://explorer.solana.com/tx/4vZH7JhGp6T59Q7LwR59gzSQEv5f5vsx8VPKZAHbknsDbpMZMsnNpBzQG2SUKyvV3j9V3E24o3MuHkoVXFWHh3bi?cluster=devnet) |
| Start recovery (Falcon only) | Falcon only | 195,383 CU, 966 B | [tx](https://explorer.solana.com/tx/4wo6f5ZTLo21Wg3eZa4McA7FXUatAJWLEcnRDQcGc8rVLYmbjqufU5wMyxCVHLNsFBQwFw9xxQUJo5GjesSVLNb9?cluster=devnet) |
| Owner cancels recovery | owner | 3,456 CU, 251 B | [tx](https://explorer.solana.com/tx/4D5WBpUT9APiVJdi1VVxt3SNbJuNGMzCMs1LZ1ZF8CL2BjnX4DPpm8WKuvBs4cS5CzmZgc1bsmENY4ai83S8A6bZ?cluster=devnet) |
| Stage a new Falcon key | owner | 60,131 CU, 1,179 B | [tx](https://explorer.solana.com/tx/Dt3JYd2J8kM8sN6nwJzpYNNifR9vSN2DeqbTH6gbVC4TYeCaiXgUC9vyZGwNT5ZU7ZuAu4uNGydVo6MdiLAUffp?cluster=devnet) |
| Old Falcon key approves the new one | owner + Falcon | 186,359 CU, 967 B | [tx](https://explorer.solana.com/tx/2w1t8CM9XFAeANaAUBjmRedZUcVo8wUf2pBp7GSBFXBG9N5RNcSE71XSKtCZtZmaCAytem1hdKvNwDbGuKvLuMhs?cluster=devnet) |
| New Falcon key proves possession | owner + Falcon | 186,969 CU, 967 B | [tx](https://explorer.solana.com/tx/RyUCT9KNtCuECXv9anKq5bB8nE2UjKuP1j5kNKCEB2CJ8JsBjpLSKTvKGxeSLTBbsH9V8xjX4KTbwEVsTUnJWmk?cluster=devnet) |
| Hand the vault to a new owner (signed with the new Falcon key) | owner + Falcon | 185,521 CU, 966 B | [tx](https://explorer.solana.com/tx/5r5q3WSV5gL43ZC7ZLjLVLj1XggoXYETEjaiT2Uh8my8DxUcRdpAehCgZyksQQLpjPbpE7YZ77F6Ad1RWYopA6us?cluster=devnet) |

### Live web app (8 Dec 2026)

[`scripts/browser/live-e2e.mjs`](scripts/browser/live-e2e.mjs) drove [candado-two.vercel.app](https://candado-two.vercel.app) in headless Chrome. It used a throwaway devnet wallet (a Wallet Standard wallet whose key existed only for the run, with its SOL returned afterwards) and a Falcon key generated in the page. The script checks every refusal against devnet history, not just the page text. Screenshots: [refusal](docs/screenshots/live/try-without-falcon.png), [countdown](docs/screenshots/live/recovery-countdown.png), [completed](docs/screenshots/live/recovery-complete.png).

| Step in the app | Cost | Check it |
|---|---|---|
| Create vault | 56,212 CU | [tx](https://explorer.solana.com/tx/9zxk23brYrbfWpqqUtBbeobp7oPoSHvpVoYAoNDDpmeXq6jas9JiuFrseDLYimeNdpyPGRaFG4CH782GMFYnZUn?cluster=devnet) |
| Activate with the in-browser Falcon key | 193,415 CU | [tx](https://explorer.solana.com/tx/2xT9ZPPFGtGDfY4Bc5bTLmeC5FsGPbGW7Wmthkiqhnagsbb34A4VfPrJBzR6yPx3guuwuFKvoWNDtS24yeW7K8GR?cluster=devnet) |
| Lock + register the test mint | 12,494 CU | [tx](https://explorer.solana.com/tx/3pW1Uz598AAXHVM6woCJ3MavazaRSJuTvsGadeQEywzbmDvQhssAdPAE9C2eZ5ZpKqNEZBMnEgtBokMwYUSaqTDx?cluster=devnet) |
| "Try without Falcon" on a mint: **refused onchain** (`Custom(6000)`) | 31,543 CU | [tx](https://explorer.solana.com/tx/66RcQyHPeVbYxETPCNhMZ8dtHj6BZgajaXKHCJd9XFzpCPZCN92gsbRRRi7VnFDiXRDEJcG7nMzypuNCEFbSZDVs?cluster=devnet) |
| Mint with both keys | 218,179 CU | [tx](https://explorer.solana.com/tx/4nY75dpfqr5z57nzRJypJ68nwLjW3tr3m36VfCrjW4Ec1qy3rM3jQB6uqEy9mRui6KAJT1gnpNBvoh9Y5fqBc6Mn?cluster=devnet) |
| Lock + register the demo beacon (deployed from the browser) | 14,753 CU | [tx](https://explorer.solana.com/tx/5UgpmQK8ya3PYHJaHNEoqH8jBXHH14PWJAf4Y9PGw6yUUddeZSgQo7uhBFumnBsirYnZb89Tfmyaaiu2cYLv8qHc?cluster=devnet) |
| "Try without Falcon" on the upgrade: **refused onchain** (`Custom(6000)`) | 25,461 CU | [tx](https://explorer.solana.com/tx/4uKioVhJTFH2gXWFVL8m6duryT2nJkyPnyFYomMn4jvFUCYAFL457mhimk7Jtcmv3KYdHRz7VH5nL27BXHt9NWdk?cluster=devnet) |
| Upgrade beacon v1 → v2 with both keys (ping log then reads `beacon v2`) | 209,101 CU | [tx](https://explorer.solana.com/tx/vcKa1Z8LYqUtfWgkVCwXXEczPYDkVJyPwdLY69ahhKt6yiuPGMiiX2Sz4W4jPP39orpkXEsS9yRkzQ2MFWJRRUK?cluster=devnet) |
| Treasury transfer with both keys | 197,229 CU | [tx](https://explorer.solana.com/tx/4Wx2rtc7g79M8A2icyWu92zoUqK8XjuTBqxpniN75PmjgteEPkFxKXtGvpgzimUbeH8cNCZKT71BcMSytEbxoUtN?cluster=devnet) |
| Start recovery with Falcon only (countdown shown) | 195,365 CU | [tx](https://explorer.solana.com/tx/BQ3Nv3YBa8uAwbwADhCtaVB28bcFKahmLRyXjQikUoyzyN19GTM5a7acwm25JWSANQF8XRQcGGxyC8zAwqTJtCF?cluster=devnet) |
| Owner cancels | 3,456 CU | [tx](https://explorer.solana.com/tx/46Qxt6xgw17L3qQ5Zr3hzSJNihQWzA2KE4i19D6mPc5ZR63qAZiy9Ruv6gfgjBnzcZKPmfuhy2jV6nMN1NkUCyMU?cluster=devnet) |
| Start again, wait out the 60 s demo delay | 185,780 CU | [tx](https://explorer.solana.com/tx/nReEPSYmsZWwxqUnr9XCLUa8wf6fHUn3SSUdvHMqQCuekmrCDeG9Dia5ApWDH6L2gHn9aCNqfL35f34coM1Qzc6?cluster=devnet) |
| Complete recovery: the new owner holds the vault | 3,476 CU | [tx](https://explorer.solana.com/tx/2c8moZy6DnUTTKHbmVA6nT1Anf28uAsqs8qERzNBZaXg2i56pynwZy5d3XY8P8PTDRyAkhkW8EP6NsmCrbZsiZPA?cluster=devnet) |

### Squads v4 as the owner

[`scripts/squads/squads-owner-e2e.ts`](scripts/squads/squads-owner-e2e.ts) makes a Squads v4 vault PDA the Candado `owner`, so every action needs **M-of-N Ed25519 approvals in Squads and the Falcon-512 signature**. Run on devnet on 7 Dec 2026 (summary in [`docs/evidence/squads-owner-e2e-devnet.json`](docs/evidence/squads-owner-e2e-devnet.json)):

| Step | Result | Check it |
|---|---|---|
| Squads `vault_transaction_execute` → Candado `activate_vault` (Falcon proof of possession) | 204,460 CU | [tx](https://explorer.solana.com/tx/51SU95qtN4AhqXpuiycnjxFYDz5s4LiZU11kezndPM29tEAM1gBtvR3r6TdP8tNdBbpyp722oyZpio97eVAG3rkC?cluster=devnet) |
| Execute with 1 of 2 required approvals | Refused by Squads: `InvalidProposalStatus` | [tx](https://explorer.solana.com/tx/5T756oFPbK8Fv67Wzkw83QA3rWh3Kam1Z9EVv4wcjfwWjCJWirX9z5jzcM1cyfLGZh5m9mMGxRVwn5xnUdCAVLJy?cluster=devnet) |
| 2 of 3 approvals, invalid Falcon signature | Refused by Candado: `BadFalconSignature` | [tx](https://explorer.solana.com/tx/4UAMTBnWiVjEBDEEDenENYveNfnQc4fu6YPSxMNxtpeZTVooSN82pGgTD1jUs8JFvCVEcQiJ5cFj7aL5mmqUXMfv?cluster=devnet) |
| 2 of 3 approvals + Falcon: upgrade beacon v1 → v2 (Squads → Candado → loader) | 231,057 CU, 743 B | [tx](https://explorer.solana.com/tx/4hMykXpMhNPewMozAa3EfyKAv7q6pzHsSqf5dTJ24cdxHgnFus3hY432dcuyxBqsvrkodVWLK4twNdU4zB9uWGKG?cluster=devnet) |
| Falcon-only recovery start, cancelled by a Squads proposal | owner unchanged | [tx](https://explorer.solana.com/tx/3jdwD2zBCC2GgNw4MW9K4BmzD2evnChQwuCTFjQCbUgHkC7EBbZF6DvNs6ZmX5eSCCdKty5L2AB3ZDNGG2iwFSog?cluster=devnet) |

Messages that carry the 897-byte Falcon key or a 666-byte signature exceed one transaction, so they go through Squads transaction buffers (`transaction_buffer_create`/`extend`, then `vault_transaction_create_from_buffer`). The Falcon approval uses an expiry of 1,500 slots (about 10 minutes) so it outlives the proposal and approval round trips. No Candado program change was needed.

### What it refuses

| # | Attempt | What it shows | Stopped by | Evidence |
|---|---|---|---|---|
| 1 | Owner's wallet, missing Falcon signature | A stolen or forged Ed25519 key can't act | `BadFalconSignature` | [devnet tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet) |
| 2 | Former owner after recovery | Recovery really removes the old key | `NotOwner` | [devnet tx](https://explorer.solana.com/tx/49PxJjNGBeQnX5nNVzQXjRz6Ej6QpRSnsyrTFuZ19U4Bqe2ppkz7N1KuEiEsT7mscSDnZ872ynQ8v86MmumxSGgz?cluster=devnet) |
| 3 | Old single key upgrades after lock | The authority really moved | loader: `Incorrect authority` | integration script (preflight) |
| 4 | Old mint key mints after lock | Same for mints | SPL Token: `owner does not match` | integration script (preflight) |
| 5 | Complete recovery before the deadline | The delay holds | `RecoveryNotReady` | script; test `complete_before_eta_fails` |
| 6 | Owner cancels after the deadline | The veto ends when completion opens | `RecoveryWindowClosed` | test `complete_before_eta_fails` |
| 7 | Replay a used signature | Nonce binding | `StaleNonce` | test `replayed_signature_is_stale_nonce` |
| 8 | Signature made for another cluster | Genesis hash binding | `BadFalconSignature` | test `wrong_cluster_hash_is_rejected` |
| 9 | Any one-byte change to a signed message | Message integrity | verifier rejects all 40,035 | test `verifier_rejects_every_single_byte_change_to_a_signed_message` |
| 10 | A different program buffer under an approved upgrade | Approval binds the exact code | signed message changes | test `upgrade_buffer_digest_commits_to_entire_payload` |

Rows 3–5 were rejected during the script's preflight simulation, so they have no explorer links. Tests 5–8 are in [`program/tests/tests`](program/tests/tests), 9 in [`program/signer/tests`](program/signer/tests), 10 in [`actions.rs`](program/programs/candado/src/actions.rs).

## Run it

**Prerequisites:**
- Node 24.12 and pnpm 10.26.2, for the SDK, CLI, API and app.
- For the program: Rust (stable 1.100 for the LiteSVM tests), Agave CLI 4.1.2, `cargo-build-sbf` 4.1.0 with platform-tools v1.56, and Anchor 1.2.2.

**No keys needed:**

```sh
pnpm install
pnpm --filter @candado/sdk build                 # build the SDK (other packages import it)
pnpm test                                        # SDK 43-44 + API 6 tests (see step 4 above)

cd program
cargo build-sbf --arch v3 --tools-version v1.56  # devnet only accepts sBPF v3 builds
cd tests && cargo test --release && cd ..        # LiteSVM: 46 + 12 + 11 passed
cargo test -p candado --lib                      # host unit tests: 9 passed
cd signer && cargo test --release && cd ../..    # 40,035-mutation fixture: 1 passed; also builds the Rust signer

node api/dev-server.ts                           # mainnet scan API on :8787 (needs MAINNET_RPC_URL, see below)
pnpm --filter @candado/app dev                   # web app on :5173, devnet
```

| Do this | See this |
|---|---|
| `node cli/dist/index.js scan JAU2MU1R9ZkxCYYaH4YEP1SYUi51Y4g1xNjK2uU18aAT` (after `pnpm -r build`) | `[✓] Quantum-locked  upgrade authority`, held by a Candado vault signer |
| `node cli/dist/index.js scan dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH --mainnet` | `[◐] Partly exposed`, Squads v4, 4 of 5 voters, members listed |

**With a devnet keypair** (test SOL only; one run nets about 0.05 SOL):

```sh
pnpm -r build && ./demo/beacon/build.sh          # CLI + beacon v1/v2 programs
FUNDER=~/.config/solana/<devnet-keypair>.json bash scripts/integration-devnet.sh
KEYPAIR=~/.config/solana/<devnet-keypair>.json node scripts/squads/squads-owner-e2e.ts   # Squads v4 owner, ~0.14 SOL
KEYPAIR=~/.config/solana/<devnet-keypair>.json node scripts/squads/all-actions-devnet.ts  # every action once, ~0.01 SOL net
# Live web app in headless Chrome (Playwright is not a repo dependency; point PLAYWRIGHT_DIR at an install):
KEYPAIR=~/.config/solana/<devnet-keypair>.json PLAYWRIGHT_DIR=<dir with node_modules/playwright> node scripts/browser/live-e2e.mjs
```

The script refuses mainnet. Other settings:
- `cli/.env.example`: RPC URL, keypair path, Falcon key path.
- `api/.env.example`: `MAINNET_RPC_URL`, server-side only.
- `app/.env.example`: public devnet RPC.

Never commit a filled `.env`; key files are gitignored.

## Status: what is real and what is not yet

| Part | State |
|---|---|
| Candado program | Live on devnet (hardened build, 7 Dec 2026). Not on mainnet. Unaudited |
| Devnet flow (lock, upgrade, mint, transfer, recovery) | Exercised end to end on devnet with test SOL |
| Owner and Falcon key rotation | Exercised on devnet ([all-actions run](docs/evidence/all-actions-devnet.json)) |
| `transfer_token`, `set_mint_authority`, `set_program_authority` | Exercised on devnet ([all-actions run](docs/evidence/all-actions-devnet.json), [`scripts/squads/all-actions-devnet.ts`](scripts/squads/all-actions-devnet.ts)) |
| Scanner + mainnet scan API | Live (read-only) |
| SDK | Published: `@candado/sdk` 0.1.1 (compute limits from devnet measurements, receipt read-back) |
| Web app | Live at [candado-two.vercel.app](https://candado-two.vercel.app) (devnet). The whole Lock → Use (mint, upgrade, transfer) → Recover flow passed in a browser against the live site on 8 Dec 2026 ([steps and txs](#live-web-app-8-dec-2026)) |
| Squads v4 vault as the vault owner | Tested end to end on devnet: create, activate, register, upgrade, recovery cancel; threshold and Falcon refusals ([Squads](#squads-v4-as-the-owner)) |
| Real users or real money | None |

## Limitations

- **Unaudited, devnet only.** The program and the `solana_falcon512` verifier it depends on have no audit. The program's own upgrade authority is a single devnet key we hold.
- **Recovery during a real Ed25519 break is not guaranteed.** Whoever can forge the owner's signature can also cancel recoveries until Solana stops accepting broken Ed25519 signatures. See the [threat model](docs/THREAT_MODEL.md#recovery-trade-off).
- **A stolen Falcon key can start recoveries** (the owner must watch and cancel), and repeated restarts are a nuisance attack. The fix is to rotate the Falcon key.
- **Key custody is basic.** The Falcon key lives in an encrypted file (CLI) or in browser memory for the session (app). Production needs a hardware or multi-party signer.
- **Cost:** each Falcon-checked action uses about 183–220k CU on devnet (231k through Squads). The SDK requests 245–290k CU limits (measured max + 30%). The upgrade transaction has 66 bytes of headroom in the 1,232-byte legacy limit.
- **Scanner coverage:** it decodes Ed25519 keys, Candado vaults and Squads v4. Squads v3, SPL Governance and other programs show as `Unknown`. PDA identification reads recent transactions and is slow on public RPCs.
- **Not integrated with Solana's native recovery-key program** (not live yet). Candado is a separate, complementary layer.
- **No outside users.** Every transaction in this README came from our own devnet wallets.

## Costs, business model, traction, next

- **Costs (devnet, 7–8 Dec 2026):**
  - 5,000 lamports fee per transaction signature, paid by the sender.
  - Vault rent: 0.00349685 SOL (1,230-byte account), paid by the owner.
  - One full integration run: about 0.05 SOL net. All-actions run: about 0.011 SOL net. Live browser run: about 0.043 SOL net. Squads owner run: about 0.14 SOL (multisig, proposal and transaction-buffer rent).
  - Upgrading the program to the 464,200-byte hardened build cost about 0.015 SOL.
- **Who pays us:** nobody; no revenue mechanism is built.
- **Traction:** none outside the team.
- **Feedback:** none received yet. Outreach kit and feedback template: [docs/OUTREACH.md](docs/OUTREACH.md).
- **Next:**
  1. Get one outside team to scan and lock a devnet authority, and publish their feedback.
  2. Decode Squads v3 and SPL Governance in the scanner.
  3. Get an audit, and support a hardware or multi-party Falcon signer.
  4. Design the bridge to Solana's native recovery keys.

## Layout

| Folder | What it is |
|---|---|
| [`program/`](program) | Anchor program `candado` ([`programs/candado/src`](program/programs/candado/src)), LiteSVM tests ([`tests/`](program/tests)), Rust Falcon signer and fixture tests ([`signer/`](program/signer)) |
| [`sdk/`](sdk) | `@candado/sdk`: message builder, Falcon signer, key files, instruction builders, flows, scanner |
| [`cli/`](cli) | `candado` CLI: keygen, vault, lock, upgrade, mint, transfer, recover, scan |
| [`api/`](api) | Read-only mainnet scan endpoint (Vercel function) |
| [`app/`](app) | Web app (Vite, React, Solana wallet adapter): Scan, Lock, Use, Recover, vault page |
| [`demo/beacon`](demo/beacon) | Demo program: logs `beacon v1` or `beacon v2` |
| [`scripts/`](scripts) | Devnet integration script, buffer helper, [Squads v4 owner and all-actions e2e](scripts/squads), [live web app e2e](scripts/browser) |
| [`docs/`](docs) | Threat model, message format and vectors, scanner, screenshots |
| [`design/`](design) | Design system used by the app |

## Disclosure

- **Team:** solo project by Onyewuchi Emmanuel ([@EmekaManuel](https://github.com/EmekaManuel)).
- **When it was built:**
  - The first commit is `d190090` on **7 Dec 2026**. All commits up to `faaf41e` are dated 7 Dec 2026; later commits are dated 7–8 Dec 2026.
  - TODO(official hackathon start date). If 7 Dec falls before it, the work up to `faaf41e` is pre-existing: judge only what was added after it, shown in TODO(compare link, e.g. https://github.com/EmekaManuel/candado/compare/faaf41e...main).
  - No code from earlier projects is reused.
- **Open-source components:**
  - Blueshift's [`solana_falcon512`](https://github.com/blueshift-gg/solana-falcon512) (MIT, unaudited): onchain verification.
  - [`falcon512-js`](https://www.npmjs.com/package/falcon512-js), the Falcon reference implementation compiled to WebAssembly: signing in the SDK and browser.
  - PQClean through [`pqcrypto-falcon`](https://crates.io/crates/pqcrypto-falcon): Rust test signer.
  - Anchor, `@solana/web3.js`, `@noble/hashes`, `@noble/ciphers`, LiteSVM, Vite, React and Solana Wallet Adapter.
  - Test tooling only: the Squads SDK [`@sqds/multisig`](https://www.npmjs.com/package/@sqds/multisig) (Squads v4 owner e2e) and Playwright (live browser e2e; not a repo dependency).

  Full credits are in [CREDITS.md](CREDITS.md).
- **AI use:** the code was written with Claude Code (Anthropic) under the author's direction, prompt by prompt from [`build-prompts.md`](build-prompts.md) against the spec in [`CLAUDE.md`](CLAUDE.md). Tests and devnet runs checked each step; numbers in this README come from those runs.

## License

MIT, see [LICENSE](LICENSE).
