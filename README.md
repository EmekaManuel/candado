# Candado

**A second, post-quantum lock on the keys that can rewrite Solana programs, mint tokens and move treasuries.**

Candado is a Solana program, plus a TypeScript SDK, CLI, scanner and web app. It holds a protocol's authority (a program's upgrade authority, a token's mint or freeze authority, or treasury funds) in a vault. Every use of that authority needs two signatures: the owner's normal Ed25519 wallet signature, and a **Falcon-512** signature (a NIST-selected post-quantum, lattice-based signature, also called FN-DSA) that the program verifies onchain. If Ed25519 is ever broken, the Falcon key alone can move the vault to a new owner after a public delay.

**Status: runs on Solana devnet with test SOL only. Unaudited, and it depends on an unaudited onchain Falcon verifier.** The scanner reads mainnet but never sends a transaction there. Candado complements Solana's planned native recovery-key program for user accounts; it does not replace it.

| | |
|---|---|
| Live demo | TODO(redeployed web app URL) · [Mainnet scan API](https://candado-two.vercel.app/api/scan?address=MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr) (earlier deployment, live) |
| Demo video | TODO(demo video URL) |
| Proof | [Upgrade with both keys](https://explorer.solana.com/tx/4p21PvM4B7QtUPJjS4fMQHLyMPqhYrPYA5MbCix442skKSTu39VSTyepEbUgMSyXKQunyYFB7m41oq184236BdEY?cluster=devnet) · [Refused without Falcon](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet) · [Program on devnet](https://explorer.solana.com/address/Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd?cluster=devnet) |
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

On 7 Dec 2026 we ran the full flow on devnet against the current (hardened) program. A demo program, `beacon`, started on a single Ed25519 upgrade key. Its authority moved into a Candado vault in one transaction. It was then upgraded from v1 to v2 with the owner's wallet **and** a Falcon-512 signature verified onchain: **343,434 compute units (CU) in a 1,166-byte transaction** ([tx](https://explorer.solana.com/tx/4p21PvM4B7QtUPJjS4fMQHLyMPqhYrPYA5MbCix442skKSTu39VSTyepEbUgMSyXKQunyYFB7m41oq184236BdEY?cluster=devnet)). Afterwards the program logs `beacon v2` ([tx](https://explorer.solana.com/tx/4UYHPFtJYZVMMCxB3VFEkGu2RDxczXJrfkZ5qYA3QJzt1jt9ycJE9CHxPTraqrNyC18nirencWXiNk5VTjUfGrYB?cluster=devnet)).

From the same vault, a transfer signed by the owner's wallet without a valid Falcon signature failed onchain with `BadFalconSignature` ([tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet)).

Reproduce it:
- end to end on devnet: [`scripts/integration-devnet.sh`](scripts/integration-devnet.sh) (needs a funded devnet keypair);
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
curl -s https://api.devnet.solana.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":["9hj7qE1DeBEXMPK1GBPLeYZ98Tt5xPs3mUjeo6ARxfNT",{"encoding":"jsonParsed","dataSlice":{"offset":0,"length":0}}]}' | grep -o '"authority":"[^"]*"'
# "authority":"G4BCEkDA4jxbq7Ygf5DeGxDzLdtuizMzGYdEuzuLv5nQ"
```

That address is `9hj7…` (beacon `7NSqX1ro…dz4y`'s ProgramData). Check that it is the Candado vault's signer, a program-derived address (PDA: an address with no private key that only the Candado program can sign for):

```sh
solana find-program-derived-address Ha9NHiH8RjLiUgJUDKvcUcgnAwHC1sbFMY2UpJ6qQMVd string:signer pubkey:FFXJht7G7hPth4hGVCvpVCtmKPDw5SSnc2h3C8r8c1U5
# G4BCEkDA4jxbq7Ygf5DeGxDzLdtuizMzGYdEuzuLv5nQ ...
```

So the only way to upgrade `beacon` is through the Candado program. Open the [upgrade transaction](https://explorer.solana.com/tx/4p21PvM4B7QtUPJjS4fMQHLyMPqhYrPYA5MbCix442skKSTu39VSTyepEbUgMSyXKQunyYFB7m41oq184236BdEY?cluster=devnet) to see the Candado instruction invoke the loader's upgrade.

**3. Watch it refuse.** Two real devnet transactions that failed onchain on 7 Dec 2026:

| Attempt | Program log | Check |
|---|---|---|
| Owner's wallet signs, Falcon signature missing | `Error Code: BadFalconSignature. Error Number: 6000. Error Message: Falcon signature did not verify.` | [tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet) |
| The former owner's key, after a Falcon recovery moved the vault | `Error Code: NotOwner. Error Number: 6009. Error Message: Caller is not the vault owner.` | [tx](https://explorer.solana.com/tx/49PxJjNGBeQnX5nNVzQXjRz6Ej6QpRSnsyrTFuZ19U4Bqe2ppkz7N1KuEiEsT7mscSDnZ872ynQ8v86MmumxSGgz?cluster=devnet) |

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
| "smart wallets and multisigs that also require a post-quantum signature" | Vault actions need owner Ed25519 + Falcon-512 verified onchain: [upgrade](https://explorer.solana.com/tx/4p21PvM4B7QtUPJjS4fMQHLyMPqhYrPYA5MbCix442skKSTu39VSTyepEbUgMSyXKQunyYFB7m41oq184236BdEY?cluster=devnet), [mint](https://explorer.solana.com/tx/2ZCauvUXJpsVBRVsVnXiX7jtyp58fMuGGLL1tia89NuCVaMDj1MvrgoE5232bku7MqQrbbTf8zJGxqu1qenerj4V?cluster=devnet), [transfer](https://explorer.solana.com/tx/4dGYs4w13t7GyYEiK8qBHUY4fPXkLi42KiBANiC15F2uaRAtVVSDYCznueFZ6a8x7KgH8Sx3KrUcpVfuLmvAavdP?cluster=devnet) | [`actions.rs`](program/programs/candado/src/actions.rs) |
| Negative: Ed25519 alone can't act | `BadFalconSignature` onchain ([tx](https://explorer.solana.com/tx/MxodBjYYUxJjt74X4VLQPxXoMUdUpdDNMxBuQ4jyENjKKz9oLxeyLoX8BW6QTXk95FdAXEoytD9StZHFByc22EV?cluster=devnet)); test `bad_falcon_signature` per action | [`actions.rs` tests](program/tests/tests/actions.rs) |
| "post-quantum signatures in wallets" | Falcon-512 key generation and signing built into the web app (WASM), with an encrypted backup file (scrypt + AES-256-GCM); app not yet redeployed | [`app/src/Lock.tsx`](app/src/Lock.tsx), [`sdk/src/keyfile.ts`](sdk/src/keyfile.ts) |

### Readiness (supporting)

| Requirement (brief's words) | Evidence | Code |
|---|---|---|
| "scanners and dashboards that show where apps, programs and infrastructure rely on cryptography that will need replacing" | Live mainnet scan API (step 1 above); 14 recorded mainnet/devnet targets with readiness scores ([table](PROGRESS.md)); Token-2022 output matches `spl-token display` field by field | [`sdk/src/scan`](sdk/src/scan), [`api/`](api) |

### Developer tools (supporting)

| Requirement (brief's words) | Evidence | Code |
|---|---|---|
| "SDKs, libraries and examples for using post-quantum cryptography on Solana" | [`@candado/sdk`](https://www.npmjs.com/package/@candado/sdk) 0.1.0 on npm; a clean install signs 666-byte Falcon signatures that verify; byte-exact message spec with Rust/TS vectors | [`sdk/`](sdk), [`docs/MESSAGE_FORMAT.md`](docs/MESSAGE_FORMAT.md) |

### Judging criteria

| Criterion | Evidence |
|---|---|
| Real problem | Single-key and all-Ed25519 authorities in [recorded mainnet fixtures](sdk/test/scan.test.ts) |
| Working end-to-end demo | [`scripts/integration-devnet.sh`](scripts/integration-devnet.sh) passed from a fresh wallet on 7 Dec 2026; every step is in [Proof](#proof) |
| Sound cryptography | Falcon is not hand-rolled: verify with Blueshift `solana_falcon512`, sign with the Falcon reference code (WASM) cross-checked against PQClean. Domain-separated, nonce-bound messages. The verifier rejects all 40,035 one-byte changes to a signed message (`verifier_rejects_every_single_byte_change_to_a_signed_message`) |
| Quality of execution | 68 LiteSVM + 9 host + 1 fixture tests in Rust, 44 SDK + 6 API tests; [threat model](docs/THREAT_MODEL.md) with findings and fixes |

## Proof

All on Solana devnet, 7 Dec 2026, against the current program build (464,200 bytes; `solana program dump` matches the local build byte for byte, [deploy tx](https://explorer.solana.com/tx/2HZTjELogtDpgnJKDz64AeXxPncQotMo9S5A2semy5Xr48mA18bMLbQnkyqgqEdkjUtr4ZKe9F8MXMdYhfV65aik?cluster=devnet)).

| What | Result | Check it |
|---|---|---|
| Create vault (Falcon key registered) | 104,729 CU, 1,195 B | [tx](https://explorer.solana.com/tx/2PLQZFYGVg3o8YRe593nU5tefceVHGQYE6oU7Dg4Z15QC6KDbESVHS7Y441xxPdfprmZk6f61gWo3KLXKejYoRTb?cluster=devnet) |
| Activate (Falcon proof of possession) | 317,504 CU, 934 B | [tx](https://explorer.solana.com/tx/2YnVQVDSUjjioeuPzfKrDc224NEe8En9YZDwdGZ3vVFnJwwnjMDwPpYzvTCVCjUnUh3XwuszY6jhtr9GHhES9Apt?cluster=devnet) |
| Lock beacon's upgrade authority | 14,753 CU, 459 B | [tx](https://explorer.solana.com/tx/3V9PB4aPoqgwBmFEZxaAffbe2DbZPe2hKFVA3ZrESgZqJjA3ggkUCm3f6dgCdoxXTSnA7tovdsWnYRaJF7w5wLVE?cluster=devnet) |
| Upgrade beacon v1 → v2 (both keys) | 343,434 CU, 1,166 B | [tx](https://explorer.solana.com/tx/4p21PvM4B7QtUPJjS4fMQHLyMPqhYrPYA5MbCix442skKSTu39VSTyepEbUgMSyXKQunyYFB7m41oq184236BdEY?cluster=devnet) |
| Beacon now logs `beacon v2` | ping | [tx](https://explorer.solana.com/tx/4UYHPFtJYZVMMCxB3VFEkGu2RDxczXJrfkZ5qYA3QJzt1jt9ycJE9CHxPTraqrNyC18nirencWXiNk5VTjUfGrYB?cluster=devnet) |
| Lock a test mint's authority | 10,994 CU, 457 B | [tx](https://explorer.solana.com/tx/YVHy6CWHiKW4Rfe52rtreaGaTWcKFFpaSiSMVdnsfm5piQ49kkHcvG9qKUHCox2Mmir5pVGUt7ikq1Af8s1YQun?cluster=devnet) |
| Mint 1,000 tokens (both keys) | 324,052 CU, 1,074 B | [tx](https://explorer.solana.com/tx/2ZCauvUXJpsVBRVsVnXiX7jtyp58fMuGGLL1tia89NuCVaMDj1MvrgoE5232bku7MqQrbbTf8zJGxqu1qenerj4V?cluster=devnet) |
| Treasury sends 0.005 SOL (both keys) | 321,556 CU, 1,041 B | [tx](https://explorer.solana.com/tx/4dGYs4w13t7GyYEiK8qBHUY4fPXkLi42KiBANiC15F2uaRAtVVSDYCznueFZ6a8x7KgH8Sx3KrUcpVfuLmvAavdP?cluster=devnet) |
| Recovery started with Falcon only | 319,290 CU, 966 B | [tx](https://explorer.solana.com/tx/4Fg85x4tsyjZB3C3d4mT5tCX8nG6oFrDLyhN47jW9ZwzuegN43gRq4JtAbeaLq16p8EtJLfY69xgnWcTXGSHDc4j?cluster=devnet) |
| Owner cancels it | 3,456 CU, 251 B | [tx](https://explorer.solana.com/tx/5eb3qG2xjLpJNa7sXskpPsjjVkAhWnsrkkZ7kAWVEuL32cQiS1BvFixZ8HtPy9ACVM2XGXf9ZDfaB1s11JwgyEP1?cluster=devnet) |
| Recovery restarted | 329,469 CU, 966 B | [tx](https://explorer.solana.com/tx/5cPPcZptQAPcTKJnv6eNKUWJExg5HDTRHkg1XdmSjqQMkDDXgrhYS9zu8gk9reZENJvyEcKMV5ZsvEiNbmgg3PHr?cluster=devnet) |
| Completed after the 60 s demo delay | 3,476 CU, 251 B | [tx](https://explorer.solana.com/tx/3TWbXCwRQFYGx3wy4oVZj6RQzh3M7Z4kgNTS2yrkcviVzJBSaApD6nK4c2q5kCY3SMYFeXLCwPDzMexQ6eC4kb8U?cluster=devnet) |
| New owner + same Falcon key sends SOL | 331,473 CU, 1,041 B | [tx](https://explorer.solana.com/tx/Zix9r8eXP1XczaM7MrT3xcktSjpT1Lx8gmZNp6uFRifKtoAcmRaXzTikAgrshhwUDSuW6cd9r5gWMTFG5iHxmPZ?cluster=devnet) |

Vault `FFXJht7G7hPth4hGVCvpVCtmKPDw5SSnc2h3C8r8c1U5`, beacon `7NSqX1roSzb9v9cE92azxHdDNriWQy2qnizYm83edz4y`, mint `Ac87WozgVWpp9Ts73Rs2YVGUezhkzVpJw5bfMp1gFKet`. A Falcon verification costs about 320k CU, not the ~175k the verifier crate documents; every action fits under the SDK's limits (measured + 30%).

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
cd tests && cargo test --release && cd ..        # LiteSVM: 46 + 12 + 10 passed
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
| Owner and Falcon key rotation | Built; tested in LiteSVM only |
| `transfer_token`, `set_mint_authority` | Built; tested in LiteSVM only |
| Scanner + mainnet scan API | Live (read-only), on an earlier deployment |
| SDK | Published: `@candado/sdk` 0.1.0 |
| Web app | Built (`pnpm build` passes); the current version is not deployed yet: TODO(redeployed app URL) |
| Squads v4 vault as the vault owner | Documented as a possible composition; not tested end to end |
| Real users or real money | None |

## Limitations

- **Unaudited, devnet only.** The program and the `solana_falcon512` verifier it depends on have no audit. The program's own upgrade authority is a single devnet key we hold.
- **Recovery during a real Ed25519 break is not guaranteed.** Whoever can forge the owner's signature can also cancel recoveries until Solana stops accepting broken Ed25519 signatures. See the [threat model](docs/THREAT_MODEL.md#recovery-trade-off).
- **A stolen Falcon key can start recoveries** (the owner must watch and cancel), and repeated restarts are a nuisance attack. The fix is to rotate the Falcon key.
- **Key custody is basic.** The Falcon key lives in an encrypted file (CLI) or in browser memory for the session (app). Production needs a hardware or multi-party signer.
- **Cost:** each Falcon-checked action uses about 320–345k CU (a 400k+ compute limit). The upgrade transaction has 66 bytes of headroom in the 1,232-byte legacy limit.
- **Scanner coverage:** it decodes Ed25519 keys, Candado vaults and Squads v4. Squads v3, SPL Governance and other programs show as `Unknown`. PDA identification reads recent transactions and is slow on public RPCs.
- **Not integrated with Solana's native recovery-key program** (not live yet). Candado is a separate, complementary layer.
- **No outside users.** Every transaction in this README came from our own devnet wallets.

## Costs, business model, traction, next

- **Costs (devnet, 7 Dec 2026):**
  - 5,000 lamports fee per transaction signature, paid by the sender.
  - Vault rent: 0.00349685 SOL (1,230-byte account), paid by the owner.
  - One full integration run: about 0.05 SOL net.
  - Upgrading the program to the 464,200-byte hardened build cost about 0.015 SOL.
- **Who pays us:** nobody; no revenue mechanism is built.
- **Traction:** none outside the team.
- **Feedback:** none received yet.
- **Next:**
  1. Deploy the current web app.
  2. Test a Squads v4 vault as the Candado owner end to end.
  3. Decode Squads v3 and SPL Governance in the scanner.
  4. Get an audit, and support a hardware or multi-party Falcon signer.
  5. Design the bridge to Solana's native recovery keys.

## Layout

| Folder | What it is |
|---|---|
| [`program/`](program) | Anchor program `candado` ([`programs/candado/src`](program/programs/candado/src)), LiteSVM tests ([`tests/`](program/tests)), Rust Falcon signer and fixture tests ([`signer/`](program/signer)) |
| [`sdk/`](sdk) | `@candado/sdk`: message builder, Falcon signer, key files, instruction builders, flows, scanner |
| [`cli/`](cli) | `candado` CLI: keygen, vault, lock, upgrade, mint, transfer, recover, scan |
| [`api/`](api) | Read-only mainnet scan endpoint (Vercel function) |
| [`app/`](app) | Web app (Vite, React, Solana wallet adapter): Scan, Lock, Use, Recover, vault page |
| [`demo/beacon`](demo/beacon) | Demo program: logs `beacon v1` or `beacon v2` |
| [`scripts/`](scripts) | Devnet integration script, buffer helper |
| [`docs/`](docs) | Threat model, message format and vectors, scanner, screenshots |
| [`design/`](design) | Design system used by the app |

## Disclosure

- **Team:** solo project by Onyewuchi Emmanuel ([@EmekaManuel](https://github.com/EmekaManuel)).
- **When it was built:**
  - The first commit is `d190090` on **7 Dec 2026**. All commits up to `faaf41e` are dated 7 Dec 2026.
  - TODO(official hackathon start date). If 7 Dec falls before it, the work up to `faaf41e` is pre-existing: judge only what was added after it, shown in TODO(compare link, e.g. https://github.com/EmekaManuel/candado/compare/faaf41e...main).
  - No code from earlier projects is reused.
- **Open-source components:**
  - Blueshift's [`solana_falcon512`](https://github.com/blueshift-gg/solana-falcon512) (MIT, unaudited): onchain verification.
  - [`falcon512-js`](https://www.npmjs.com/package/falcon512-js), the Falcon reference implementation compiled to WebAssembly: signing in the SDK and browser.
  - PQClean through [`pqcrypto-falcon`](https://crates.io/crates/pqcrypto-falcon): Rust test signer.
  - Anchor, `@solana/web3.js`, `@noble/hashes`, `@noble/ciphers`, LiteSVM, Vite, React and Solana Wallet Adapter.

  Full credits are in [CREDITS.md](CREDITS.md).
- **AI use:** the code was written with Claude Code (Anthropic) under the author's direction, prompt by prompt from [`build-prompts.md`](build-prompts.md) against the spec in [`CLAUDE.md`](CLAUDE.md). Tests and devnet runs checked each step; numbers in this README come from those runs.

## License

MIT, see [LICENSE](LICENSE).
