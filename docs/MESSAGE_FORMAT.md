# Candado message format v1

Every Falcon-protected action signs one fixed-size message. The program **rebuilds the message** from
instruction data, accounts, the vault's current nonce and a built-in cluster hash. The client sends only the
signature, never the message, so a signature can only authorise exactly what the program reconstructs.

Source of truth: [`program/programs/candado/src/message.rs`](../program/programs/candado/src/message.rs).
Machine-readable vectors: [`message-vectors.json`](message-vectors.json). The SDK must reproduce them byte for byte.

## Layout (157 bytes)

| Offset | Size | Field | Notes |
| --- | --- | --- | --- |
| 0 | 12 | domain tag | ASCII `Candado_V1` followed by two `0x00` bytes (hex `43616e6461646f5f5631 0000`) |
| 12 | 32 | cluster genesis hash | raw bytes of the base58 genesis hash; stops cross-cluster replay |
| 44 | 32 | program id | the Candado program |
| 76 | 32 | vault | vault PDA address |
| 108 | 1 | action | see table below |
| 109 | 8 | nonce | u64 little-endian. Must equal the current vault nonce. Successful authorization or recovery finalization advances it. |
| 117 | 8 | expiry_slot | u64 little-endian; rejected when `current slot > expiry_slot` |
| 125 | 32 | args_hash | `sha256( borsh_args || account_key_1 || account_key_2 || ... )` |

`12 + 32 + 32 + 32 + 1 + 8 + 8 + 32 = 157`.

> Note on the domain tag: `"Candado_V1\0"` is 11 bytes; the spec fixes the tag at 12 bytes (and the total at 157),
> so the tag is zero-padded to 12 bytes. The two trailing NULs are part of the format.

### Actions

| Value | Name |
| --- | --- |
| 0 | INIT |
| 1 | UPGRADE |
| 2 | SET_PROGRAM_AUTHORITY |
| 3 | MINT_TO |
| 4 | SET_MINT_AUTHORITY |
| 5 | TRANSFER_SOL |
| 6 | TRANSFER_TOKEN |
| 7 | ROTATE_FALCON |
| 8 | ROTATE_OWNER |
| 9 | INIT_RECOVERY |
| 10 | CANCEL_RECOVERY |

### args_hash

`sha256` over the action's canonical inputs followed by the 32-byte account keys listed below, in order.
Canonical inputs include Borsh instruction arguments and the designated values derived from onchain accounts.
Binding the inputs and account keys scopes the signature to the approved action.

Sysvars, the system program and the upgradeable loader are not hashed (they are fixed by address
constraints); the token program **is** hashed, because SPL Token vs Token-2022 changes what the action does.

| Action | Instruction | Canonical args (bytes, in order) | Account keys (in order) |
| --- | --- | --- | --- |
| 0 INIT | `activate_vault` | none | owner, vault |
| 1 UPGRADE | `upgrade_program` | SHA-256 of the full loader buffer payload (32 bytes, derived from account data) | owner, vault, vault_signer, program, program_data, buffer, spill |
| 2 SET_PROGRAM_AUTHORITY | `set_program_authority` | `make_immutable` (1 byte, 0/1) | owner, vault, vault_signer, program, program_data, new_authority (only if present) |
| 3 MINT_TO | `mint_to` | `amount` u64 LE | owner, vault, vault_signer, mint, to, token_program |
| 4 SET_MINT_AUTHORITY | `set_mint_authority` | `kind` (1 = mint, 2 = freeze) then Borsh `Option<Pubkey>` (`00`, or `01` + 32 bytes) | owner, vault, vault_signer, mint, token_program |
| 5 TRANSFER_SOL | `transfer_sol` | `amount` u64 LE (lamports) | owner, vault, vault_signer, to |
| 6 TRANSFER_TOKEN | `transfer_token` | `amount` u64 LE (base units) | owner, vault, vault_signer, mint, from, to, token_program |
| 7 ROTATE_FALCON (approve, signed by the OLD key) | `rotate_falcon_key` | `sha256(new_falcon_pubkey)` (32) then `00` | owner, vault, staged_key |
| 7 ROTATE_FALCON (possession, signed by the NEW key) | `activate_rotated_key` | `sha256(new_falcon_pubkey)` (32) then `01` | owner, vault, staged_key |
| 8 ROTATE_OWNER | `rotate_owner` | `new_owner` (32) | owner, vault |
| 9 INIT_RECOVERY | `init_recovery` | `new_owner` (32) | vault (the fee payer is **not** hashed, so anyone can submit) |
| 10 CANCEL_RECOVERY | (reserved) | | `cancel_recovery` is owner-only (Ed25519), no Falcon signature |

`vault_signer` is the PDA `[b"signer", vault]` that holds the authorities and treasury; `staged_key` is the PDA
`[b"staged", vault]` that holds a new Falcon key during rotation. The trailing phase byte on ROTATE_FALCON keeps the
old-key approval and the new-key proof of possession from ever being interchangeable. The instruction data of every Falcon action is
`discriminator || args (Borsh) || nonce u64 || expiry_slot u64 || falcon_sig [666]`.

For UPGRADE, the loader buffer is validated before the program hashes all bytes after the 37-byte loader v3
header, including any trailing bytes. The digest is part of `args_hash`. Instruction data stays unchanged.
Signing clients must adopt the new upgrade preimage together with the hardened program. The browser hashes
the bundled ELF locally. In the CLI, supply the reviewed ELF with `--so`, including when reusing `--buffer`.

## Cluster genesis hash

The program learns the genesis hash from a **hard-coded constant selected by a cargo feature** (`devnet`, the only
supported cluster; building with no cluster feature is a compile error). Alternatives considered: passing the hash in
and comparing (adds nothing, since the program cannot verify it), or storing it per vault (a creator could store the
wrong cluster). The constant fixes the signing domain for this binary. Operators must deploy the correct binary
and program identity for the cluster. Clients check the RPC-reported genesis hash before writes.
Devnet: `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`.

## Check order (`verify_falcon`)

1. `nonce == vault.nonce`, else `StaleNonce` (replays of an old signature land here)
2. vault status fits the action (INIT needs Pending, everything else needs Active), else `AlreadyActive` / `NotActive`
3. `clock.slot <= expiry_slot`, else `Expired`
4. rebuild the message, verify the Falcon-512 signature against the vault's prepared key, else `BadFalconSignature`
5. `vault.nonce += 1`

If a subsequent CPI fails, Solana rolls the nonce increment back with the transaction. Successful recovery
cancellation and completion also advance the nonce to retire outstanding authorizations. At `u64::MAX` the nonce
stays exhausted and finalization can still resolve an existing recovery.

## Signature encoding

Compressed Falcon-512, header `0x39`, **zero-padded to exactly 666 bytes**. Signers (pqcrypto-falcon, falcon512-js)
emit 648 to 662 bytes; the padding is required and is checked by the verifier.

## Worked examples

Shared inputs: genesis hash = `0x11`x32, program id = `0x22`x32, vault = `0x33`x32, owner = `0x44`x32.

### Vector 1: INIT, nonce 0, expiry 1000

```
args_hash = sha256(owner || vault)
          = 8c0dd7494fdf000151a850d34a888e1d974ee33abe80b5732779d71fe86278b7
message   = 43616e6461646f5f56310000111111111111111111111111111111111111111111111111111111111111111122222222222222222222222222222222222222222222222222222222222222223333333333333333333333333333333333333333333333333333333333333333000000000000000000e8030000000000008c0dd7494fdf000151a850d34a888e1d974ee33abe80b5732779d71fe86278b7
```

Annotated:

```
43616e6461646f5f56310000                                          domain tag (12)
1111111111111111111111111111111111111111111111111111111111111111  genesis hash
2222222222222222222222222222222222222222222222222222222222222222  program id
3333333333333333333333333333333333333333333333333333333333333333  vault
00                                                                action INIT
0000000000000000                                                  nonce 0
e803000000000000                                                  expiry_slot 1000
8c0dd7494fdf000151a850d34a888e1d974ee33abe80b5732779d71fe86278b7  args_hash
```

### Vector 2: TRANSFER_SOL, nonce 7, expiry 123456789

Args are Borsh `u64` amount = 1,000,000 (`40420f0000000000`). Accounts are
`[owner 0x44.., vault 0x33.., vault_signer 0x66.., destination 0x55..]`.

```
args_hash = a48e8c6925bad1ca3b7e5b2ff13cac3434ef201525e7ddbdcd881b1daa32b441
message   = 43616e6461646f5f5631000011111111111111111111111111111111111111111111111111111111111111112222222222222222222222222222222222222222222222222222222222222222333333333333333333333333333333333333333333333333333333333333333305070000000000000015cd5b0700000000a48e8c6925bad1ca3b7e5b2ff13cac3434ef201525e7ddbdcd881b1daa32b441
```

### Generated corpus

The Rust and TypeScript tests independently build 128 messages and compare the SHA-256 of their concatenation
to the digest in `message-vectors.json`. For case `i`, a shared xorshift32 stream supplies the domain keys,
`i % 35` argument bytes, `1 + i % 7` ordered account keys, a sampled nonce, and the expiry. Cases cycle through
action tags and exercise zero, maximum and sampled nonces. The generator exists only in the tests.
