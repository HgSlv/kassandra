#!/usr/bin/env bash
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

mkdir -p "$tmp_dir/bin"
cat > "$tmp_dir/bin/npx" <<SHIM
#!/usr/bin/env bash
if [ "\${1:-}" = "mmdc" ]; then
  shift
  exec "$repo_dir/node_modules/.bin/mmdc" -p "$repo_dir/puppeteer-config.json" "\$@"
fi
real_npx="\$(PATH="\${PATH#$tmp_dir/bin:}" command -v npx)"
exec "\$real_npx" "\$@"
SHIM
chmod +x "$tmp_dir/bin/npx"
export PATH="$tmp_dir/bin:$PATH"

cd "$repo_dir"
npm run build

./bin/run.js build ./test-diagrams -o "$tmp_dir/test-diagrams.svg" -r main
./bin/run.js build ./.kassandra-c4 -o "$tmp_dir/kassandra-c4.svg" -r system-context

for output in "$tmp_dir/test-diagrams.svg" "$tmp_dir/kassandra-c4.svg"; do
  test -s "$output" || { echo "smoke FAILED: $output missing or empty" >&2; exit 1; }
done

echo "smoke OK"
