# Decisions

## My own generator, not Sloth

Sloth would have been the obvious choice and I'd still start there for a team. It gives you burn-rate alerts from a short spec. What it didn't give me was the dashboard and the value files for a Prometheus without the Operator, all from the same source.

There's also a cost problem. Sloth computes the three-day window from raw series, and this Prometheus runs on a shared server with about 1 GB to spare. Here, windows up to six hours read the raw counters, and the longer ones average recorded five-minute rates. A 30-day budget then reads one series per SLO.

The price is about 500 lines of JavaScript to look after. The spec stays close to Sloth's, so moving over wouldn't be hard.

## Burn rates with two windows

An alert on "errors above 0.1% for five minutes" fires on every blip. These follow the Google SRE workbook: alert on how fast the budget is going, and require a long window and a short one to agree. The long one shows it matters, the short one shows it's still happening.

| | Windows | Burn rate | Budget gone by then |
|---|---|---|---|
| page | 1h and 5m | 14.4x | 2% |
| page | 6h and 30m | 6x | 5% |
| ticket | 1d and 2h | 3x | 10% |
| ticket | 3d and 6h | 1x | 10% |

A page holds back the ticket for the same SLO and environment. When the page clears, the ticket goes out, so there's still something to follow up.

If a production SLO has no data for ten minutes, that pages too. With no data the other alerts can't fire.

## What counts as bad

A 404 or a 422 is the API doing its job, so only 5xx counts. Latency includes failed requests, otherwise an API that fails quickly looks fast.

The latency target is "within 500 ms" and not a p99. 500 ms is a histogram bucket, so it's an exact count that adds up over a month. A p99 doesn't.

Until the first failure there is no `status="500"` series, and Prometheus returns nothing instead of zero. The error queries fall back to `0 * total` for that reason.

## What's missing

There's no check that an enrolment was really saved. I'd add a probe that enrols and reads it back. On EKS the web SLO needs another source, because an ALB takes Traefik's place.

I haven't written down what happens when a budget runs out, since that's for a team to agree. My starting point would be: under 25% left, only fixes and reliability work ship; at zero, nothing else until it recovers.
