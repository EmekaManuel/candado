# Credits

Candado does not implement Falcon itself. It depends on:

- **solana_falcon512** (Blueshift, MIT). Onchain Falcon-512 verification. **Unaudited.**
- **PQClean** (various permissive licenses) and **pqcrypto-falcon** (MIT/Apache-2.0). Falcon-512 signing and key generation (Rust via pqcrypto-falcon, JS via PQClean WASM).

Candado inherits the risk of these unaudited components. See README and docs/THREAT_MODEL.md.
