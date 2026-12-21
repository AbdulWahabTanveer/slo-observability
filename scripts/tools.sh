# shellcheck shell=bash
# Sourced by the other scripts: pinned tool images, run through Docker so nothing needs installing.
# Works on Linux, macOS and Git Bash on Windows (where Docker needs a Windows path and no path mangling).
# Bump a version here and in .github/workflows/ci.yml together.
PROM_IMAGE="prom/prometheus:v3.17.0"          # same Prometheus as the prometheus chart 31.3.1 runs
ALERTMANAGER_IMAGE="prom/alertmanager:v0.35.1"
KUBECONFORM_IMAGE="ghcr.io/yannh/kubeconform:v0.8.0-alpine"
HELM_IMAGE="alpine/helm:4.3.3"

export MSYS_NO_PATHCONV=1
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOUNT="$(cd "$ROOT" && (pwd -W 2>/dev/null || pwd))"

promtool()    { docker run --rm -v "$MOUNT:/w" -w /w --entrypoint promtool "$PROM_IMAGE" "$@"; }
amtool()      { docker run --rm -v "$MOUNT:/w" -w /w --entrypoint amtool "$ALERTMANAGER_IMAGE" "$@"; }
kubeconform() { docker run --rm -v "$MOUNT:/w" -w /w --entrypoint /kubeconform "$KUBECONFORM_IMAGE" "$@"; }
helm()        { docker run --rm -v "$MOUNT:/w" -w /w "$HELM_IMAGE" "$@"; }
