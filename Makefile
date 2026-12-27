# Needs Node.js 24 and Docker. The other tools run from the images in scripts/tools.sh.
.PHONY: install generate check test test-rules test-alertmanager validate-k8s validate-live ci playground-up playground-down

install:
	npm ci

generate: install
	npm run generate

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

# Set LIVE_BASE=../eks-gitops-platform/platform/live to layer this on the real live values.
validate-live: install
	scripts/validate-live.sh

ci: check test test-rules test-alertmanager validate-k8s validate-live

playground-up:
	docker compose -f playground/compose.yaml up -d
	@echo "Grafana http://localhost:3000/d/slo-overview  Prometheus http://localhost:9090  Alertmanager http://localhost:9093"
	@echo "Break something: node tools/burn/burn.mjs fast-burn"

playground-down:
	docker compose -f playground/compose.yaml down -v
