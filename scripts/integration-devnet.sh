#!/usr/bin/env bash
# End-to-end devnet test of the Candado CLI from a FRESH wallet:
#   keygen -> deploy beacon v1 (single key) -> vault create (demo) -> lock beacon -> scan
#   -> upgrade without Falcon (rejected) -> old key alone can't touch it -> upgrade to v2 with owner + Falcon
#   -> mint authority: lock + mint -> treasury: transfer SOL
#   -> recovery: complete-too-early (rejected) -> owner cancels -> restart -> wait demo delay -> complete
#   -> new owner + same Falcon key acts; old owner rejected
# Requires: solana CLI, spl-token CLI, jq, node, built cli (pnpm -r build) and demo/beacon/build.sh output.
# Env: FUNDER (keypair that pays for the run, default ~/.config/solana/candado-devnet.json).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
URL="https://api.devnet.solana.com"
FUNDER="${FUNDER:-$HOME/.config/solana/candado-devnet.json}"
CLI=(node "$ROOT/cli/dist/index.js" --url "$URL")
TMP="$(mktemp -d)"
trap 'echo "artifacts (keys) in $TMP"' EXIT
pass() { printf '  \033[32mPASS\033[0m %s\n' "$*"; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$*"; exit 1; }
step() { printf '\n== %s\n' "$*"; }
# expect_ok <pattern> <cmd...>: command succeeds and prints pattern
expect_ok() { local pat="$1"; shift; local out; out="$("$@" 2>&1)" || { echo "$out"; fail "command failed: $*"; }; echo "$out" | sed 's/^/    /'; grep -q -- "$pat" <<<"$out" || fail "expected '$pat'"; pass "$pat"; }
# expect_err <pattern> <cmd...>: command FAILS and prints pattern
expect_err() { local pat="$1"; shift; local out; if out="$("$@" 2>&1)"; then echo "$out"; fail "expected failure: $*"; fi; echo "$out" | sed 's/^/    /'; grep -q -- "$pat" <<<"$out" || fail "expected error '$pat'"; pass "rejected: $pat"; }

for b in solana spl-token jq node; do command -v "$b" >/dev/null || fail "missing $b"; done
[ -f "$ROOT/cli/dist/index.js" ] || fail "build the CLI first: pnpm -r build"
[ -f "$ROOT/demo/beacon/out/beacon_v2.so" ] || fail "build beacon first: demo/beacon/build.sh"
[ "$(solana genesis-hash --url "$URL")" = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG" ] || fail "RPC is not devnet"

step "fresh wallet"
WALLET="$TMP/wallet.json"; solana-keygen new --no-bip39-passphrase -s -o "$WALLET" >/dev/null
OWNER=$(solana address -k "$WALLET")
solana transfer --allow-unfunded-recipient -k "$FUNDER" --url "$URL" "$OWNER" 1.2 >/dev/null
echo "  owner $OWNER  balance $(solana balance --url "$URL" "$OWNER")"
export SOLANA_KEYPAIR="$WALLET" CANDADO_FALCON_KEY="$TMP/falcon.key.json"
export CANDADO_PASSPHRASE="integration-$(openssl rand -hex 8)"

step "keygen (encrypted Falcon key file)"
expect_ok "encrypted" "${CLI[@]}" keygen
grep -q '"name": "aes-256-gcm"' "$CANDADO_FALCON_KEY" && ! grep -q '"sk"' "$CANDADO_FALCON_KEY" && pass "key file holds only ciphertext"
[ "$(stat -f %Lp "$CANDADO_FALCON_KEY" 2>/dev/null || stat -c %a "$CANDADO_FALCON_KEY")" = "600" ] && pass "key file mode 600"

step "deploy beacon v1 with a single Ed25519 upgrade key"
solana-keygen new --no-bip39-passphrase -s -o "$TMP/beacon-keypair.json" >/dev/null
BEACON=$(solana address -k "$TMP/beacon-keypair.json")
solana program deploy "$ROOT/demo/beacon/out/beacon_v1.so" --program-id "$TMP/beacon-keypair.json" -k "$WALLET" --url "$URL" --max-sign-attempts 30 >/dev/null
echo "  beacon $BEACON"
expect_ok "beacon v1" "${CLI[@]}" ping "$BEACON"
expect_ok "Quantum-exposed" "${CLI[@]}" scan "$BEACON"

step "vault create (demo vault, 60 s recovery delay)"
OUT=$("${CLI[@]}" vault create --demo --delay 60 --label integration 2>&1) || { echo "$OUT"; fail "vault create"; }
echo "$OUT" | sed 's/^/    /'
VAULT=$(awk '/^vault  /{print $2}' <<<"$OUT"); VS=$(awk '/^vault signer/{print $3}' <<<"$OUT")
[ -n "$VAULT" ] && pass "vault $VAULT"
expect_ok "status           Active  \[DEMO" "${CLI[@]}" vault show

step "lock beacon (SetAuthority -> vault signer + register, one tx)"
expect_ok "locked upgrade authority" "${CLI[@]}" lock program "$BEACON"
expect_ok "Quantum-locked" "${CLI[@]}" scan "$BEACON"
[ "$(solana program show "$BEACON" --url "$URL" --output json | jq -r .authority)" = "$VS" ] && pass "upgrade authority = vault signer"

step "prepare the reviewed beacon v2 payload"
BEACON_ELF="$ROOT/demo/beacon/out/beacon_v2.so"
BUFFER=$(KEYPAIR="$WALLET" bash "$ROOT/scripts/beacon-write-buffer.sh" "$VS")
[ -n "$BUFFER" ] || fail "beacon buffer was not created"

step "try without Falcon"
expect_ok "rejected onchain: BadFalconSignature" "${CLI[@]}" upgrade "$BEACON" --buffer "$BUFFER" --so "$BEACON_ELF" --without-falcon
expect_err "Incorrect authority" solana program set-upgrade-authority "$BEACON" --new-upgrade-authority "$OWNER" -k "$WALLET" --url "$URL" --skip-new-upgrade-authority-signer-check

step "upgrade beacon to v2: owner Ed25519 + Falcon-512"
expect_ok "upgraded" "${CLI[@]}" upgrade "$BEACON" --buffer "$BUFFER" --so "$BEACON_ELF"
sleep 2
expect_ok "beacon v2" "${CLI[@]}" ping "$BEACON"

step "mint authority: lock + mint"
MINT=$(spl-token create-token --decimals 0 --url "$URL" --fee-payer "$WALLET" --mint-authority "$WALLET" --output json | jq -r .commandOutput.address)
spl-token create-account "$MINT" --url "$URL" --fee-payer "$WALLET" --owner "$OWNER" >/dev/null
ATA=$(spl-token address --token "$MINT" --owner "$OWNER" --verbose --url "$URL" --output json | jq -r .associatedTokenAddress)
[ -n "$ATA" ] && [ "$ATA" != "null" ] || fail "could not resolve the token account"
echo "  mint $MINT  token account $ATA"
expect_ok "locked mint authority" "${CLI[@]}" lock mint "$MINT"
expect_err "owner does not match" spl-token mint "$MINT" 5 "$ATA" --url "$URL" --fee-payer "$WALLET" --mint-authority "$WALLET"
expect_ok "minted 1000" "${CLI[@]}" mint "$MINT" "$ATA" 1000
[ "$(spl-token balance --address "$ATA" --url "$URL")" = "1000" ] && pass "balance 1000"

step "treasury: transfer SOL from the vault signer"
solana transfer --allow-unfunded-recipient -k "$WALLET" --url "$URL" "$VS" 0.02 >/dev/null
solana-keygen new --no-bip39-passphrase -s -o "$TMP/dest.json" >/dev/null
DEST=$(solana address -k "$TMP/dest.json")
expect_ok "sent 5000000 lamports" "${CLI[@]}" transfer sol "$DEST" 5000000
[ "$(solana balance --lamports --url "$URL" "$DEST" | awk '{print $1}')" = "5000000" ] && pass "destination received 5000000 lamports"

step "recovery with the demo delay"
NEW="$TMP/new-owner.json"; solana-keygen new --no-bip39-passphrase -s -o "$NEW" >/dev/null
NEW_OWNER=$(solana address -k "$NEW")
expect_ok "recovery started" "${CLI[@]}" --vault "$VAULT" recover start "$NEW_OWNER"
expect_ok "RECOVERY PENDING" "${CLI[@]}" --vault "$VAULT" vault show
expect_err "RecoveryNotReady" "${CLI[@]}" --vault "$VAULT" recover complete
expect_ok "recovery cancelled" "${CLI[@]}" --vault "$VAULT" recover cancel
expect_ok "recovery started" "${CLI[@]}" --vault "$VAULT" recover start "$NEW_OWNER"
echo "  waiting 65 s (demo delay 60 s)"; sleep 65
expect_ok "owner is now $NEW_OWNER" "${CLI[@]}" --vault "$VAULT" recover complete

step "after recovery: new owner + same Falcon key acts, old owner can't"
solana transfer --allow-unfunded-recipient -k "$WALLET" --url "$URL" "$NEW_OWNER" 0.02 >/dev/null
expect_err "NotOwner" "${CLI[@]}" --vault "$VAULT" transfer sol "$DEST" 1000000
expect_ok "sent 1000000 lamports" "${CLI[@]}" --keypair "$NEW" --vault "$VAULT" transfer sol "$DEST" 1000000

step "return leftover SOL to the funder"
solana transfer -k "$NEW" --url "$URL" "$(solana address -k "$FUNDER")" ALL --allow-unfunded-recipient >/dev/null 2>&1 || true
solana transfer -k "$WALLET" --url "$URL" "$(solana address -k "$FUNDER")" ALL >/dev/null 2>&1 || true

printf '\n\033[32mALL PASSED\033[0m  vault %s  beacon %s  mint %s\n' "$VAULT" "$BEACON" "$MINT"
