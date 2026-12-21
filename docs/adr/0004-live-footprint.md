# 4. On the live demo box: rules and dashboards only

**Status:** accepted

## Context

The live course platform runs on a single-node k3s server that other services share: 2 vCPU and about 1 GB of free memory. Its monitoring is the community `prometheus` chart (31.3.1, Prometheus 3.17, 2 days of retention, 30s scrape and rule interval) and the `grafana` chart (10.5.15), both deployed by Argo CD from `platform/live` in eks-gitops-platform. There is no Prometheus Operator, so no `PrometheusRule` objects, and no Alertmanager.

## Decision

Add nothing that runs. The live integration is two extra Helm value files, generated from the spec ([live/](../../live/README.md)):

- `prometheus-slo.yaml` adds the rule groups as a new rule file (`serverFiles.slo_rules.yml`) and lists it in `rule_files`. Helm merges maps, so the existing `recording_rules.yml`, the chart's scrape configs and every other setting are left alone.
- `grafana-slo.yaml` adds the SLO dashboard to the existing `default` dashboard provider.

Both are listed after the existing value file in the Argo CD Applications. CI renders both charts at their pinned versions with these files ([scripts/validate-live.sh](../../scripts/validate-live.sh)) and checks what Prometheus will load and what Grafana will show, with and without the existing live values underneath.

The alert rules are evaluated on the live box too. With no Alertmanager they notify nobody, but their state is visible in Prometheus and on the dashboard's "Firing SLO alerts" panel (from the `ALERTS` series). Routing is shown and tested in this repo instead ([alertmanager/](../../alertmanager)), and runs in the [playground](../game-day.md).

## Cost

| | Added |
|---|---|
| Pods, containers, sidecars | none |
| Active series | 69 recorded (3 SLOs x 2 environments x 11, plus 3 objectives), and 2 more per pending or firing alert |
| Prometheus memory | well under 1 MiB: head series cost a few KiB each |
| Disk over 2 days | about 1 MiB (69 series x 5,760 samples, compressed) |
| Rule evaluation | 3 groups every 30s, measured at 3 to 5 ms per group in the playground. The heaviest queries read the raw request counters over windows of up to 6 hours: 720 samples per series at a 30s scrape, times the handful of route and status series per environment |
| Grafana | one more dashboard JSON in an existing ConfigMap (about 50 KB) |

The 30-day windows are averaged from recorded 5m rates read every 5 minutes, so their cost does not grow with the number of raw series ([ADR 0001](0001-slos-as-code-generator.md)).

## Consequences

- With 2 days of retention, the 3-day window and the 30-day budget on the live box only cover 2 days ([ADR 0003](0003-burn-rate-windows.md)). Raising `server.retention` to 7d costs disk (5 more days of everything the box scrapes, on the 4 GiB volume) but no extra memory, since Prometheus keeps only recent data in memory; it is left at 2d because the box is shared.
- Nothing pages from the live box. That is a demo choice: a real deployment adds Alertmanager (about 30 MiB) with the config in this repo.
