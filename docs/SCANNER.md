# Scanner

`sdk/src/scan` answers one question for a program, mint or wallet: **which authorities does it depend on, and how quantum-exposed is each?** It only reads the chain: its data source has no way to send a transaction.

```
candado scan <address>             # devnet
candado scan <address> --mainnet   # mainnet, read-only ($CANDADO_MAINNET_RPC_URL or the public RPC)
GET /api/scan?address=<address>    # mainnet via api/ (RPC key stays on the server)
```

## What it reads

| Target | Authorities |
| --- | --- |
| Upgradeable program | ProgramData upgrade authority (option byte at offset 12, key at 13) |
| Loader-v4 program | authority at offset 8; `Finalized` means no authority |
| BPF Loader 1/2 program | none (can't be upgraded) |
| SPL Token mint | mint authority, freeze authority |
| Token-2022 mint | mint and freeze authorities, plus every extension authority: transfer fee config and withdraw withheld, close, confidential transfer, interest rate, permanent delegate, transfer hook, confidential transfer fee, metadata pointer, metadata update, group pointer, group update, group member pointer, scaled UI amount, pause, permissioned burn |
| Wallet | upgradeable programs it can upgrade (`getProgramAccounts` on the loader, memcmp at offset 13); SPL / Token-2022 mints where it is mint or freeze authority (where the RPC allows) |
| Token account / Candado vault / Squads multisig | redirected to the mint / vault signer / Squads vault #0 |

All layouts were taken from the owning program's source. The offsets are listed at the top of `layouts.ts`.

## Who controls an authority

| Authority is… | How the scanner knows | Status |
| --- | --- | --- |
| absent | option/COption is None or all zeros | **Immutable** ■ |
| on the Ed25519 curve | `PublicKey.isOnCurve` | **Quantum-exposed** ✗ |
| a Candado vault signer | `signer(K) == authority` for an account K in a recent transaction that invoked Candado; then K is fetched, must be owned by Candado and decode as a Vault | **Quantum-locked** ✓ (if the vault is active) |
| a Squads v4 vault | `vault(K, i) == authority` (seeds `["multisig", K, "vault", i]`, i < 8) for K in a recent transaction that invoked Squads v4; then K must be owned by `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` and decode as a Multisig | **Partly exposed** ◐. Quantum-exposed if the threshold is 1 or an Ed25519 config authority can change members alone |
| any other PDA | not decoded; programs seen in its recent transactions are listed, no guess is made | **Unknown** ? |

A PDA can't be reversed, so candidates come from up to 15 recent transactions of the authority, plus the ProgramData for programs. Nothing is reported as Candado or Squads unless the account decodes. On rate-limited RPCs a 20-second time budget applies, and the result says how many transactions weren't checked.

## Readiness score

Each authority gets points: Quantum-locked 100, Immutable 100, Partly exposed 50, Unknown 25, Quantum-exposed 0. The target's score is the weighted mean.

Critical authorities count three times. These are the ones that can change code or take funds: upgrade authority, mint authority, permanent delegate. A wallet that controls nothing has no score, and gets a note that its own address is a public key.

Every authority comes with plain-English reasons and one "next" line. Results describe what an authority is and what that means. They never call a named protocol unsafe.

## Limits

- Squads v3 (`SMPLecH…`), SPL Governance and other multisig programs are not decoded: they show as Unknown, with the program listed.
- Wallet mode doesn't search Token-2022 extension authorities. Scan the mint for those.
- Public RPCs block or rate-limit some calls. The public devnet RPC refuses `getProgramAccounts` on the token programs, which the report states. Use your own RPC for complete wallet scans.
- The API's cache and rate limit are per instance, in memory.

## Tests

`sdk/test/scan.test.ts` replays real chain data recorded with `sdk/scripts/record-fixtures.mjs` (`sdk/test/fixtures/*.json`). Replay is strict: a call that wasn't recorded fails. The Token-2022 fixture was checked field by field against `spl-token display`.
