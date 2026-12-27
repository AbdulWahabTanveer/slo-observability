#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/tools.sh
source "$(dirname "$0")/tools.sh"
cd "$ROOT"

amtool check-config alertmanager/alertmanager.yml

failed=0 count=0
while IFS='|' read -r receivers labels; do
  receivers="$(echo "$receivers" | tr -d ' ')"
  [[ -z "$receivers" || "$receivers" == \#* ]] && continue
  count=$((count + 1))
  # shellcheck disable=SC2086 # labels are deliberately split into one argument each
  if out="$(amtool config routes test --config.file=alertmanager/alertmanager.yml --verify.receivers="$receivers" $labels 2>&1)"; then
    echo "ok    $receivers <- $labels"
  else
    echo "FAIL  expected $receivers <- $labels: $out"
    failed=1
  fi
done < alertmanager/routes.test
echo "$count route tests"
exit "$failed"
