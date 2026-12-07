#!/usr/bin/env bash
# Writes the beacon v2 ELF to a new upgrade buffer and hands the buffer to the vault signer PDA.
#
# Buffer-authority rule: the loader's `Upgrade` instruction requires
#   buffer.authority == programdata.upgrade_authority == the signing authority.
# After the beacon is locked, the upgrade authority is the vault signer PDA [b"signer", vault], which
# can only sign inside Candado (invoke_signed). So the buffer is written with the payer key (a PDA cannot
# sign the many `Write` txs) and then its authority is moved to the vault signer PDA. From then on only
# Candado (owner + Falcon) can use it; the payer can no longer close or rewrite it. If you hand it to the
# wrong address, the buffer's lamports are stuck until that authority closes it.
#
# usage: scripts/beacon-write-buffer.sh <VAULT_SIGNER_PDA>      (prints the buffer address)
set -euo pipefail
VS="${1:?usage: $0 <vault-signer-pda>}"
KEYPAIR="${KEYPAIR:-$HOME/.config/solana/candado-devnet.json}"
URL="https://api.devnet.solana.com" # devnet only, never mainnet
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SO="$ROOT/demo/beacon/out/beacon_v2.so"
[ -f "$SO" ] || { echo "missing $SO: run demo/beacon/build.sh" >&2; exit 1; }

BUF=$(solana program write-buffer "$SO" --url "$URL" -k "$KEYPAIR" --use-rpc --max-sign-attempts 20 --output json | jq -r .buffer)
solana program set-buffer-authority "$BUF" --new-buffer-authority "$VS" --url "$URL" -k "$KEYPAIR" >&2
echo "$BUF"
