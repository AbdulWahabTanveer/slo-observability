# Live overlay: adding the SLOs to the live k3s demo

The live course platform is deployed by Argo CD from [eks-gitops-platform](https://github.com/AbdulWahabTanveer/eks-gitops-platform) (`gitops/clusters/live/apps`). Its Prometheus is the community `prometheus` chart 31.3.1 in `monitoring`, without the Operator or Alertmanager; its Grafana is the `grafana` chart 10.5.15. Both take their settings from value files in `platform/live`.

The two files here are **generated** (`npm run generate`) from the same spec as everything else, so they cannot drift from the tested rules and dashboard. Do not edit them; change `slo/course-platform.yaml` and regenerate.

| File | Goes to (in eks-gitops-platform) | Adds |
|---|---|---|
| [prometheus-slo.yaml](prometheus-slo.yaml) | `platform/live/prometheus-slo.yaml` | `serverFiles.slo_rules.yml` (the 3 SLO rule groups) and `rule_files` listing it next to the existing two |
| [grafana-slo.yaml](grafana-slo.yaml) | `platform/live/grafana-slo.yaml` | the `slo-overview` dashboard in the existing `default` provider |

## Steps

1. Copy the files (or run `scripts/copy-to-platform.sh <path to eks-gitops-platform>`, which also prints what to change next):

   ```bash
   cp live/prometheus-slo.yaml live/grafana-slo.yaml ../eks-gitops-platform/platform/live/
   ```

2. In `gitops/clusters/live/apps/prometheus.yaml`, list the new file **after** the existing one:

   ```yaml
   valueFiles: [$values/platform/live/prometheus.yaml, $values/platform/live/prometheus-slo.yaml]
   ```

3. In `gitops/clusters/live/apps/grafana.yaml`, the same:

   ```yaml
   valueFiles: [$values/platform/live/grafana.yaml, $values/platform/live/grafana-slo.yaml]
   ```

4. Nothing else changes: `platform/live/prometheus.yaml` and `grafana.yaml` stay as they are. eks-gitops-platform's `scripts/validate-addons.sh` picks the new value files up from the Applications and renders both charts with them.

After Argo CD syncs, the configmap-reload sidecar reloads Prometheus (no restart), and Grafana's file provider picks the dashboard up within a minute: https://grafana.demos.bitsaway.com/d/slo-overview.

## Why separate files

Helm merges maps from later value files into earlier ones and replaces lists. `prometheus-slo.yaml` only adds a new key under `serverFiles` and restates `rule_files` (the chart's default list, minus the two deprecated empty files, plus `slo_rules.yml`), so the existing `recording_rules.yml` group and the chart's scrape configs are untouched. `grafana-slo.yaml` adds one key under `dashboards.default`. Pasting into the existing files works too, but then the generated part has to be found and replaced by hand on every change.

`scripts/validate-live.sh` renders both charts at these versions with these files and checks the result, and with `LIVE_BASE=<eks-gitops-platform>/platform/live` it layers the existing live values underneath to prove nothing is lost:

```
prometheus: rule_files /etc/config/recording_rules.yml, /etc/config/alerting_rules.yml, /etc/config/slo_rules.yml; 10 scrape jobs
grafana: default provider dashboards course-platform.json, slo-overview.json
live overlay ok
```

## Cost on the box

No new pods or containers. 69 recorded series (3 SLOs, 2 environments) plus two per active alert: well under 1 MiB of Prometheus memory and about 1 MiB of disk over the 2-day retention. Rule evaluation is 3 groups every 30s. Details in [ADR 0004](../docs/adr/0004-live-footprint.md).

## What to expect

- **Alerts are evaluated but not sent**: there is no Alertmanager on the box. Their state shows on the dashboard's "Firing SLO alerts" panel.
- **Budgets cover 2 days, not 30**: that is the box's retention ([ADR 0003](../docs/adr/0003-burn-rate-windows.md)).
- **The web SLO depends on Traefik's service naming** (`course-<env>-course-course-platform-web-http@kubernetes`). If prod's web SLI shows no data while the site has traffic, compare `count by (service) (traefik_service_requests_total)` with the selector in the spec.
