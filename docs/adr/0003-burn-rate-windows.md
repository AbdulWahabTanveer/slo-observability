# 3. Multi-window, multi-burn-rate alerts

**Status:** accepted

## Context

An SLO alert should fire when the budget is in danger, soon enough to act, and stop when it is not. The simple options fail one way or the other:

- **Error ratio above the objective over 5 minutes** fires on every blip and wakes people for nothing.
- **Error ratio over 30 days** never fires in time.
- **One long window (1h)** detects a real burn but keeps firing for an hour after the problem is fixed.

## Decision

Use the scheme from the Google SRE workbook (chapter 5, "Alerting on SLOs"): alert on the **burn rate** (error ratio divided by the budget), and require a long and a short window to both exceed it. The long window proves enough budget was spent to matter; the short one proves it is still happening, so the alert clears minutes after the fix.

| Severity | Long / short | Burn rate | Budget spent before it can fire | `for` |
|---|---|---|---|---|
| page | 1h / 5m | 14.4x | 2% | 2m |
| page | 6h / 30m | 6x | 5% | 2m |
| ticket | 1d / 2h | 3x | 10% | 15m |
| ticket | 3d / 6h | 1x | 10% | 15m |

The short window is 1/12 of the long one, as in the workbook. `for: 2m` on pages absorbs a single bad scrape; `for: 15m` on tickets stops a ticket opening and closing around the threshold. Pages inhibit tickets for the same SLO and environment in Alertmanager, so a fast burn does not also open a ticket while someone is already on it; when the page clears the ticket goes out, which is what you want after an outage that spent a tenth of the budget.

What this looks like in practice is in the [promtool tests](../../tests/rules/api-availability.test.yml):

- 20% errors page about 7 minutes in; the ticket windows are not reached.
- A five-minute total outage pages, stops paging 30 minutes later once the 30m window is clean, and leaves a ticket, even though the 1h and 6h windows are still far over their factors.
- 0.5% errors (5x) never page and open a ticket after about 14 hours.

## Consequences

- Eight windows per SLO are recorded (5m, 30m, 1h, 2h, 6h, 1d, 3d, 30d). [ADR 0001](0001-slos-as-code-generator.md) explains how the long ones stay cheap.
- **The live box keeps 2 days of data.** Its 3d window and 30-day budget cover what Prometheus holds, so "budget remaining" there is the budget of the last two days, and the 3d/6h ticket pair behaves like a 2d/6h pair. The dashboards say 30d because that is the objective; the numbers are exact once retention covers the period (15 days on the EKS clusters, which would need remote storage such as Thanos or Mimir for the full 30). Raising the live box's retention costs disk, not memory: see [the live overlay](../../live/README.md).
- A brand-new Prometheus has no history, so for the first hours every window reads the same data and a fast burn opens a ticket too (held back by the page). The [playground](../game-day.md) shows exactly that.
