# Everything CI does, runnable locally. Needs Node.js 24 and Docker; every other tool
# (promtool, amtool, kubeconform, helm) runs from a pinned image, see scripts/tools.sh.
.PHONY: install generate check test test-rules test-alertmanager validate-k8s validate-live ci playground-up playground-down

install:
	npm ci

generate: install
	npm run generate

# Fails if a generated file differs from what the spec produces.
check: install
	npm run check

test: install
	npm test

test-rules: install
	scripts/test-rules.sh

test-alertmanager:
	scripts/test-alertmanager.sh

validate-k8s:
	scripts/validate-k8s.sh

# LIVE_BASE=../eks-gitops-platform/platform/live make validate-live also layers the existing live values.
validate-live: install
	scripts/validate-live.sh

ci: check test test-rules test-alertmanager validate-k8s validate-live

playground-up:
	docker compose -f playground/compose.yaml up -d
	@echo "Grafana http://localhost:3000/d/slo-overview  Prometheus http://localhost:9090  Alertmanager http://localhost:9093"
	@echo "Break something: node tools/burn/burn.mjs fast-burn"

playground-down:
	docker compose -f playground/compose.yaml down -v
