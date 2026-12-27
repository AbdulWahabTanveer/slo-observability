#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/tools.sh
source "$(dirname "$0")/tools.sh"
cd "$ROOT"

K8S_VERSION="${K8S_VERSION:-1.35.0}"
CRDS='https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'

kubeconform -strict -summary -kubernetes-version "$K8S_VERSION" \
  -schema-location default -schema-location "$CRDS" \
  deploy/kubernetes/prometheusrule.yaml deploy/kubernetes/grafana-dashboards.yaml
