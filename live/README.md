# Live values

Generated value files for the Prometheus and Grafana charts on the live server. That server runs neither the Prometheus Operator nor Alertmanager.

```bash
scripts/copy-to-platform.sh ../eks-gitops-platform
```

This copies both files to `platform/live/` there. Commit them and Argo CD does the rest. Add `--check` to only see whether the copies are current.

They have to stay **after** `prometheus.yaml` and `grafana.yaml` in the Argo CD Applications. Helm merges maps but replaces lists, so `prometheus-slo.yaml` repeats the full `rule_files` list, and anything added to that list elsewhere is lost.

If the web SLO shows no data while the site has visitors, compare `count by (service) (traefik_service_requests_total)` with the regex in the spec.
