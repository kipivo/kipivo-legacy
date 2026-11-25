#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
test -x apps/cli/dist/kipivo
version=$(apps/cli/dist/kipivo --version)
test -n "$version"
for command in kipivo kpvo; do
  actual_version=$(bun run --silent "$command" --version)
  test "$version" = "$actual_version"
done
