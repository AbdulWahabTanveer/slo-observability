#!/usr/bin/env bash
# Renders the live box's prometheus (31.3.1) and grafana (10.5.15) charts with the overlay files in
# live/, the way Argo CD will, and checks the result: what Prometheus loads, what Grafana shows, and
# that the manifests are valid. Used by CI and `make validate-live`. Needs Docker and Node.js.
#
# LIVE_BASE=<path to eks-gitops-platform>/platform/live also layers the existing prometheus.yaml and
# grafana.yaml underneath, which proves the overlay does not drop anything already there.
set -euo pipefail
# shellcheck source=scripts/tools.sh
source "$(dirname "$0")/tools.sh"
cd "$ROOT"

PROMETHEUS_CHART=31.3.1
GRAFANA_CHART=10.5.15
K8S_VERSION="${K8S_VERSION:-1.35.0}"
OUT=.out/live
rm -rf "$OUT" && mkdir -p "$OUT/base"

prom_values=() grafana_values=() base_flag=()
if [[ -n "${LIVE_BASE:-}" ]]; then
  cp "$LIVE_BASE/prometheus.yaml" "$OUT/base/prometheus.yaml"
  cp "$LIVE_BASE/grafana.yaml" "$OUT/base/grafana.yaml"
  prom_values+=(-f "$OUT/base/prometheus.yaml")
  grafana_values+=(-f "$OUT/base/grafana.yaml")
  base_flag=(--with-base)
  echo "layering the overlay on $LIVE_BASE"
fi

helm template prometheus prometheus --repo https://prometheus-community.github.io/helm-charts \
  --version "$PROMETHEUS_CHART" -n monitoring --kube-version "$K8S_VERSION" \
  "${prom_values[@]}" -f live/prometheus-slo.yaml > "$OUT/prometheus.yaml"
helm template grafana grafana --repo https://grafana.github.io/helm-charts \
  --version "$GRAFANA_CHART" -n monitoring --kube-version "$K8S_VERSION" \
  "${grafana_values[@]}" -f live/grafana-slo.yaml > "$OUT/grafana.yaml"

node scripts/check-live.mjs "$OUT/prometheus.yaml" "$OUT/grafana.yaml" "${base_flag[@]}"

# What the live Prometheus would load. --syntax-only skips the in-cluster service account files.
promtool check config --syntax-only "$OUT/etc-config/prometheus.yml"
for f in "$OUT"/etc-config/*rules.yml; do promtool check rules "$f"; done

kubeconform -strict -summary -kubernetes-version "$K8S_VERSION" "$OUT/prometheus.yaml" "$OUT/grafana.yaml"
