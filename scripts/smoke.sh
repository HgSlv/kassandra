#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

puppeteer_config="$repo_dir/puppeteer-config.json"

cd "$repo_dir"
npm run build

./bin/run.js build ./test-diagrams -o "$tmp_dir/test-diagrams.svg" -r main -p "$puppeteer_config"
./bin/run.js build ./.kassandra-c4 -o "$tmp_dir/kassandra-c4.svg" -r system-context -p "$puppeteer_config"

for output in "$tmp_dir/test-diagrams.svg" "$tmp_dir/kassandra-c4.svg"; do
  test -s "$output" || { echo "smoke FAILED: $output missing or empty" >&2; exit 1; }
done

echo "smoke OK"
