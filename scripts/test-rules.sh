#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/tools.sh
source "$(dirname "$0")/tools.sh"
cd "$ROOT"

promtool check rules rules/slo-rules.yml

# Each file replays days of samples, so run them side by side.
mkdir -p .out
pids=() files=(tests/rules/*.test.yml)
for f in "${files[@]}"; do
  promtool test rules "$f" > ".out/$(basename "$f").log" 2>&1 & pids+=($!)
done
failed=0
for i in "${!files[@]}"; do
  if wait "${pids[$i]}"; then echo "PASS ${files[$i]}"; else echo "FAIL ${files[$i]}"; failed=1; fi
  cat ".out/$(basename "${files[$i]}").log"
done
[[ "$failed" == 0 ]] || exit 1

node scripts/check-dashboards.mjs
promtool check rules .out/dashboard-queries.yml
