#!/usr/bin/env bash
# Builds the rules of catan-project's game server for the play page: the Rust
# crate server/rules-wasm of the checkout next to this repo, compiled to
# WebAssembly into web/src/wasm/ (gitignored), next to this engine's module.
#
# Needs cargo with the wasm32 target: rustup target add wasm32-unknown-unknown
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"

server=../catan-project/server
if [ ! -d "$server/rules-wasm" ]; then
  echo "$server/rules-wasm not found; check out catan-project next to this repo" >&2
  exit 1
fi
(cd "$server" && cargo build -q --profile web -p catan-rules-wasm --target wasm32-unknown-unknown)
mkdir -p web/src/wasm
cp "$server/target/wasm32-unknown-unknown/web/catan_table.wasm" web/src/wasm/
