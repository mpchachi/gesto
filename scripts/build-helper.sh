#!/usr/bin/env bash
# Builds the native Swift helper as a universal (arm64 + x86_64) binary and places it where
# Tauri expects sidecars: src-tauri/binaries/gesto-helper-<target-triple>.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=src-tauri/binaries
mkdir -p "$OUT" build/helper
MIN=12.0
FLAGS=(-O -whole-module-optimization -warnings-as-errors)

for arch in arm64 x86_64; do
  swiftc "${FLAGS[@]}" -target "${arch}-apple-macos${MIN}" helper/main.swift -o "build/helper/gesto-helper-${arch}"
done

lipo -create build/helper/gesto-helper-arm64 build/helper/gesto-helper-x86_64 -output build/helper/gesto-helper
lipo -info build/helper/gesto-helper

# Tauri looks for the sidecar with the triple of the target being built.
cp build/helper/gesto-helper "$OUT/gesto-helper-universal-apple-darwin"
cp build/helper/gesto-helper "$OUT/gesto-helper-aarch64-apple-darwin"
cp build/helper/gesto-helper "$OUT/gesto-helper-x86_64-apple-darwin"
echo "helper ready in $OUT"
