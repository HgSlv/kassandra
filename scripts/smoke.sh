#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

puppeteer_config="$repo_dir/puppeteer-config.json"

cd "$repo_dir"
npm run build

./bin/run.js build ./test-diagrams -o "$tmp_dir/test-diagrams.svg" -r main -p "$puppeteer_config" 2>&1 | tee "$tmp_dir/build.log"
./bin/run.js build ./.kassandra-c4 -o "$tmp_dir/kassandra-c4.svg" -r system-context -p "$puppeteer_config" 2>&1 | tee -a "$tmp_dir/build.log"

if grep -q 'Warning:' "$tmp_dir/build.log"; then
  echo "smoke FAILED: the builds printed warnings" >&2
  exit 1
fi

for output in "$tmp_dir/test-diagrams.svg" "$tmp_dir/kassandra-c4.svg"; do
  test -s "$output" || { echo "smoke FAILED: $output missing or empty" >&2; exit 1; }
done

echo "smoke OK"
