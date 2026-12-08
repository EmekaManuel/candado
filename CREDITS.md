# Credits

Candado uses existing Falcon-512 implementations and cross-checks both signers against the verifier.

- **Blueshift’s `solana_falcon512`** verifies signatures onchain. The MIT-licensed verifier is unaudited. [Verifier source](https://github.com/blueshift-gg/solana-falcon512)
- **PQClean** supplies the Rust test and fixture signer through `pqcrypto-falcon`. [PQClean](https://github.com/PQClean/PQClean) · [Rust wrapper](https://crates.io/crates/pqcrypto-falcon)
- **`falcon512-js`** builds the Falcon reference C implementation into WebAssembly for the browser and TypeScript SDK. [Falcon reference implementation](https://falcon-sign.info/) · [JavaScript package](https://www.npmjs.com/package/falcon512-js)
- **Test tooling:** the Squads SDK [`@sqds/multisig`](https://www.npmjs.com/package/@sqds/multisig) drives the Squads v4 owner test on devnet, and [Playwright](https://playwright.dev/) drives the live web app test (not a repo dependency).

Candado supplies the authorization policy, the upgradeable-loader CPI, and the delayed recovery flow. A two-signature approval is an established pattern. The project applies it directly to Solana protocol authorities, including those held by a single key today. [Threat model](docs/THREAT_MODEL.md)
