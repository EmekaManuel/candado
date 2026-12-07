#!/usr/bin/env bash
# Builds beacon v1 and v2 into demo/beacon/out/. Devnet only accepts sBPF v3 builds.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p out
cargo build-sbf --arch v3 --tools-version v1.56
cp target/deploy/beacon.so out/beacon_v1.so
cargo build-sbf --arch v3 --tools-version v1.56 --features v2
cp target/deploy/beacon.so out/beacon_v2.so
ls -l out
