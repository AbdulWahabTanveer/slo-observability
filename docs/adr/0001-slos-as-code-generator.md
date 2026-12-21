# 1. SLOs as code: one spec and a small generator

**Status:** accepted

## Context

An objective has to exist in several places at once: recording rules, alert rules, the dashboards, the alert annotations, the docs, and two deployment shapes (a plain rule file for the live box's Prometheus chart, which has no Operator, and `PrometheusRule` objects for clusters that do). Written by hand, these drift: someone changes 99.9 to 99.5 in the alert and forgets the dashboard's threshold line.

The options considered:

| | For | Against |
|---|---|---|
| Hand-written rules | Nothing to learn | Every copy drifts; nothing checks them against each other |
| [Sloth](https://github.com/slok/sloth) | Widely used, multi-window burn-rate alerts out of the box, emits plain rules or `PrometheusRule` | Computes every window, 3d included, from the raw series; dashboards and live overlays still need another tool; SLIs grouped by a label (`env`) work but its metadata rules are not built around them |
| [OpenSLO](https://github.com/OpenSLO/OpenSLO) | Vendor-neutral spec | A spec, not a generator: the Prometheus output still has to come from somewhere |
| Own spec and generator | Everything from one file; rule shape chosen for a small Prometheus | Code to own (about 300 lines) |

## Decision

`slo/course-platform.yaml` is the only place objectives, thresholds and alert windows are written. A small Node.js generator (`generator/`, one dependency: `yaml`) produces every other file, and CI runs it with `--check` so a hand edit or a forgotten regeneration fails the build.

The spec stays close to Sloth's ideas (an SLI is `errors / total`, queries take a `{{.window}}` placeholder, page and ticket alerts are window pairs), so moving to Sloth later is a mechanical change.

The generated rules make two choices that a stock tool does not:

1. **Long windows from recorded 5m rates.** Windows up to 6h are computed from the raw counters. 1d, 3d and the 30-day period average the recorded `slo:sli_errors:rate5m` and `slo:sli_requests:rate5m` series every 5 minutes (`avg_over_time(...[30d:5m])`), so the 5-minute windows tile the period. That is one series per SLO and environment instead of every raw series, and 8,640 points for 30 days instead of 86,400 at a 30s rule interval.
2. **Errors read 0, not "no data".** A counter with `status="500"` does not exist until the first 500, so a healthy service would otherwise have no error ratio at all. The error query falls back to `0 * total`.

Ratios are averaged as `avg(errors) / avg(requests)`, not as an average of 5m ratios, so a busy hour counts more than a quiet one, as it should.

## Consequences

- One change in the spec updates rules, dashboards, the live overlay and [the catalog](../slo-catalog.md) together, and the [promtool tests](../../tests/rules) show what the change does to alerting before it merges.
- The generator is code to maintain. It is small, has unit tests (`npm test`), and its output is plain Prometheus YAML that anyone can read without knowing the generator.
- The averaged long windows lag by up to 5 minutes. They feed ticket alerts and budget panels, where minutes do not matter.
