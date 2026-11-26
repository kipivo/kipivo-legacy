#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
root=$PWD
native="$root/apps/cli/dist/kipivo"
launcher="$root/apps/cli/bin/kipivo.mjs"
version=$(bun -p 'require("./apps/cli/package.json").version')
test "$("$native" --version)" = "$version"
for alias in kipivo kpvo; do
  test "$(bun run --silent "$alias" -v)" = "$version"
done

temp=$(mktemp -d)
pid=
cleanup() {
  if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; wait "$pid" || true; fi
  rm -rf "$temp"
}
trap cleanup EXIT
export KIPIVO_HOME="$temp/state"
mkdir -p "$temp/checkout/apps/web"
cd "$temp/checkout"
echo '{}' > apps/web/package.json
cat > package.json <<'JSON'
{"name":"@kipivo/monorepo","workspaces":["apps/*"],"scripts":{"check":"echo smoke-check-passed"}}
JSON

for server in "$native" "$launcher"; do
  if [[ "$server" == "$native" ]]; then client="$launcher"; else client="$native"; fi
  "$server" serve --port 0 > "$temp/serve.log" 2>&1 &
  pid=$!
  for ((i=0; i<200; i++)); do
    if [[ -f "$KIPIVO_HOME/runner.json" ]]; then break; fi
    kill -0 "$pid" || { cat "$temp/serve.log"; exit 1; }
    sleep .05
  done
  id=$("$client" run check)
  for ((i=0; i<100; i++)); do
    status=$("$client" status "$id" | bun -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).status')
    [[ "$status" == succeeded || "$status" == failed ]] && break
    sleep .05
  done
  test "$status" = succeeded
  "$client" logs "$id" | grep -F smoke-check-passed
  kill -TERM "$pid"
  wait "$pid"
  pid=
  test ! -e "$KIPIVO_HOME/runner.json"
  "$client" list | grep -F "$id"
done
