# @candado/sdk

TypeScript SDK for **Candado**, a quantum-safe second lock for the keys that control Solana protocols: program upgrade authorities, mint and freeze authorities, and treasuries.

A Candado vault holds the authority. Every sensitive action needs two signatures: the owner's normal Ed25519 signature, and a Falcon-512 signature (post-quantum, lattice-based) that the program verifies onchain. If Ed25519 is ever broken, the Falcon key alone can take control after a public time delay, and the owner can cancel during that delay.

> **Status: devnet only, unaudited.** The program and this SDK have not been audited. They also depend on an unaudited onchain Falcon verifier. Every transaction-sending flow refuses any cluster other than devnet. The scanner only reads, and it may read mainnet.
>
> Candado **complements** Solana's planned native recovery-key program for user accounts. It does not replace it. Candado covers the authorities that control whole protocols.

## Install

```sh
npm i @candado/sdk @solana/web3.js
```

ESM only. Works in Node 20+ and modern browsers. Falcon signing runs in WebAssembly (`falcon512-js`).

## Scan: who controls this program, mint or wallet?

`@candado/sdk/scan` is read-only and doesn't load the Falcon code.

```ts
import { Connection } from "@solana/web3.js";
import { connectionSource, scan } from "@candado/sdk/scan";

const conn = new Connection("https://api.mainnet-beta.solana.com");
const report = await scan(connectionSource(conn, "mainnet"), "<program, mint or wallet address>");

console.log(report.score, report.summary); // 0-100 readiness
for (const item of report.items) {
  console.log(item.icon, item.label, item.role, item.authority); // e.g. "✗ Quantum-exposed upgrade authority <key>"
  console.log("  next:", item.next);
}
```

Statuses: **Quantum-exposed** (single Ed25519 key), **Partly exposed** (Ed25519 multisig, Squads v4 decoded), **Quantum-locked** (Candado vault), **Immutable** (no authority), **Unknown** (another program's PDA). Token-2022 extension authorities are included.

## Lock and use an authority (devnet)

```ts
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  DEVNET_RPC, FalconKeypair, encryptFalconKey, keypairWallet,
  createAndActivateVault, lockProgram, writeBufferForVault, upgradeProgram,
} from "@candado/sdk";

const ctx = { connection: new Connection(DEVNET_RPC, "confirmed"), wallet: keypairWallet(ownerKeypair) };

// 1. A Falcon-512 key. Keep an encrypted backup (scrypt + AES-256-GCM); never store it in plain text.
const falcon = await FalconKeypair.generate();
const backup = encryptFalconKey(falcon, passphrase); // JSON-serialisable

// 2. Vault: create (registers the Falcon key) + activate (Falcon proof of possession). Two transactions.
const { vault, vaultSigner } = await createAndActivateVault(ctx, { falcon, label: "treasury" });

// 3. Move the program's upgrade authority to the vault signer and register it (one transaction).
await lockProgram(ctx, { vault, program: new PublicKey(programId) });

// 4. Upgrade: needs the owner's wallet AND a Falcon-512 signature, verified onchain.
const buffer = await writeBufferForVault(ctx, { vault, elf: newProgramBytes });
const tx = await upgradeProgram(ctx, { vault, program: new PublicKey(programId), buffer, falcon });
console.log(tx.signature, tx.computeUnits);
```

Other flows follow the same pattern:
- `lockMint`, `mintTo`, `setMintAuthority`
- `setProgramAuthority`
- `transferSol`, `transferToken`
- `rotateOwner`, `rotateFalconKey`

## Recovery

```ts
import { startRecovery, cancelRecovery, completeRecovery } from "@candado/sdk";

await startRecovery(ctx, { vault, newOwner, falcon });  // Falcon key only; any fee payer
await cancelRecovery(ownerCtx, { vault });              // the current owner, during the delay
await completeRecovery(ctx, { vault });                 // anyone, after the delay
```

The minimum delay is one hour. Vaults created with `demo: true` allow 60 seconds, for devnet demos only.

## Browsers

`FalconKeypair.generate`, `fromSecretKey` and `decryptFalconKey` accept `{ wasmBinary }` or `{ locateFile }` if your bundler serves the WASM itself. Keep the Falcon secret key in memory for the session only, and offer the encrypted backup as a download.

## Message format

Each Falcon signature covers a 157-byte, domain-separated message:
- the Candado tag;
- the devnet genesis hash;
- the program ID and the vault;
- the action and the vault nonce;
- an expiry slot;
- the SHA-256 of the action's arguments and every account it touches.

The program rebuilds this message onchain, so a signature can't be replayed on another cluster, vault, action or nonce. The full spec is in the repository's `docs/MESSAGE_FORMAT.md`.

## Credits

- Onchain verification: Blueshift's [`solana_falcon512`](https://github.com/blueshift-gg/solana-falcon512) (MIT, unaudited).
- Signing: [`falcon512-js`](https://www.npmjs.com/package/falcon512-js), a WebAssembly build of the Falcon reference implementation. It is cross-checked in tests against PQClean via [`pqcrypto-falcon`](https://crates.io/crates/pqcrypto-falcon).

MIT licensed.
