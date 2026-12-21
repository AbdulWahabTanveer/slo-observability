#!/usr/bin/env bash
# Copies the generated live overlay into a checkout of eks-gitops-platform, or with --check only
# reports whether the copies there are current (usable from that repo's CI).
#   scripts/copy-to-platform.sh [--check] <path to eks-gitops-platform>
set -euo pipefail
cd "$(dirname "$0")/.."

check=0
if [[ "${1:-}" == "--check" ]]; then check=1; shift; fi
platform="${1:?usage: copy-to-platform.sh [--check] <path to eks-gitops-platform>}"
[[ -d "$platform/platform/live" ]] || { echo "$platform has no platform/live folder" >&2; exit 2; }

node generator/generate.js --check >/dev/null || { echo "live/ is out of date with the spec: run npm run generate first" >&2; exit 1; }

stale=0
for f in prometheus-slo.yaml grafana-slo.yaml; do
  target="$platform/platform/live/$f"
  if cmp -s "live/$f" "$target"; then echo "current  platform/live/$f"; continue; fi
  if [[ "$check" == 1 ]]; then echo "STALE    platform/live/$f"; stale=1; else cp "live/$f" "$target"; echo "copied   platform/live/$f"; fi
done

for app in prometheus grafana; do
  if ! grep -q "platform/live/$app-slo.yaml" "$platform/gitops/clusters/live/apps/$app.yaml"; then
    echo "todo     gitops/clusters/live/apps/$app.yaml: add \$values/platform/live/$app-slo.yaml after \$values/platform/live/$app.yaml in valueFiles"
    [[ "$check" == 1 ]] && stale=1
  fi
done
exit "$stale"
