#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

puppeteer_config="$repo_dir/puppeteer-config.json"

cd "$repo_dir"
npm run build

# Both at once, from one directory: parallel builds must not share temporary files.
./bin/run.js build ./test-diagrams -o "$tmp_dir/test-diagrams.svg" -r main -p "$puppeteer_config" >"$tmp_dir/test-diagrams.log" 2>&1 &
test_diagrams_build=$!
./bin/run.js build ./test-diagrams-c4 -o "$tmp_dir/c4-banking.svg" -r system-context -p "$puppeteer_config" >"$tmp_dir/c4-banking.log" 2>&1 &
c4_banking_build=$!

failed=0
wait "$test_diagrams_build" || failed=1
wait "$c4_banking_build" || failed=1
cat "$tmp_dir/test-diagrams.log" "$tmp_dir/c4-banking.log"
if [ "$failed" -ne 0 ]; then
  echo "smoke FAILED: a build failed" >&2
  exit 1
fi

if grep -q 'Warning:' "$tmp_dir/test-diagrams.log" "$tmp_dir/c4-banking.log"; then
  echo "smoke FAILED: the builds printed warnings" >&2
  exit 1
fi

for output in "$tmp_dir/test-diagrams.svg" "$tmp_dir/c4-banking.svg"; do
  test -s "$output" || { echo "smoke FAILED: $output missing or empty" >&2; exit 1; }
done

echo "smoke OK"
