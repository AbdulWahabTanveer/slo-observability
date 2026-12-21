# Contributing

Thanks for taking a look. Small, focused pull requests are easiest to review.

1. Open an issue first for anything larger than a fix, so we can agree on the approach.
2. Change objectives, SLIs and alert windows only in `slo/course-platform.yaml`, then run `npm run generate` and commit the generated files with it. CI fails if they differ.
3. A new or changed alert needs a `promtool test rules` case in `tests/rules/` that shows when it fires and when it does not, and a runbook in `docs/runbooks/` (the generator refuses an SLO whose runbook file is missing).
4. A new alert label or receiver needs a line in `alertmanager/routes.test`.
5. Run the checks CI runs: `make ci` (Node.js 24 and Docker; everything else runs from pinned images).
6. Tool image versions live in `scripts/tools.sh` and are not tracked by Dependabot. Keep Prometheus on the version the live box's prometheus chart runs, and bump the chart versions in `scripts/validate-live.sh` together with eks-gitops-platform.
7. Use [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `docs:`, `slo:` for objective changes). A decision that changes how the SLOs work gets an ADR in `docs/adr/`.
