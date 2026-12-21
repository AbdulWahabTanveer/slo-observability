# Game day: burn the budget on purpose

The playground runs the real rules, dashboard and Alertmanager routing on your machine, fed by a traffic simulator you can break. It is the quickest way to see a burn-rate alert fire, page, clear and leave a ticket.

Needs Docker (with Compose) and Node.js 24. Ports are bound to 127.0.0.1.

```bash
make playground-up          # simulator, Prometheus, Alertmanager, Grafana, and a sink for notifications
node tools/burn/burn.mjs fast-burn
```

| Where | What |
|---|---|
| http://localhost:3000/d/slo-overview | The SLO dashboard (anonymous, read-only) |
| http://localhost:9090/alerts | Alert states as Prometheus evaluates them |
| http://localhost:9093 | Alertmanager: what is firing, grouped and inhibited |
| `docker compose -f playground/compose.yaml logs -f sink` | One line per notification: which receiver got which alert |

`make playground-down` stops and removes everything, data included.

## What is in it

- **simulator** ([simulator.mjs](../tools/burn/simulator.mjs)) generates 5 API requests per second per environment (prod and dev) in-process and exports the same series the course platform does: the API's `http_request_duration_seconds` histogram (same labels and buckets) and Traefik's `traefik_service_requests_total` for the web backend. Every simulated page render calls the simulated API, so an API fault also fails pages.
- **Prometheus 3.17** with `rules/slo-rules.yml` and a 30s rule interval, as on the live box.
- **Alertmanager 0.35** with `alertmanager/alertmanager.yml` unchanged; the webhook URL files in `playground/secrets` point at the sink.
- **Grafana 12.3** (what the live box runs) with the generated dashboard.

## Scenarios

`node tools/burn/burn.mjs <scenario> [--env prod|dev] [--minutes 30]`, then `heal` to stop early or `status` to see what is on.

| Scenario | Fault | What to expect |
|---|---|---|
| `fast-burn` | 20% of API requests fail | `CourseApiAvailabilityBurn` and `CourseWebAvailabilityBurn` page in about 2 to 3 minutes. The sink shows each going to `pager` and `chat`. |
| `db-down` | every API request fails | Both availability SLOs page within about 2 minutes. |
| `latency` | 30% of API requests take 800 ms more | `CourseApiLatencyBurn` pages. Availability stays green. |
| `web-outage` | half of the pages fail at the ingress | Only `CourseWebAvailabilityBurn` pages; the API's SLOs stay green, which is the case for measuring at the edge. |
| `slow-burn` | 0.5% of API requests fail | In a fresh playground, a ticket after 15 to 20 minutes (see below). 5x is close to the 6x page line, so the simulator's random noise can briefly push the 6h/30m pair over it as well. On a Prometheus with days of history the ticket takes about 14 hours, as the [unit test](../tests/rules/api-availability.test.yml) shows. |
| any, with `--env dev` | the same, in dev | The alert has `env=dev` and goes to `chat` only. Nobody is paged. |

After `heal`, the page clears once the short windows are clean (5 minutes for the 1h/5m pair, 30 for 6h/30m), while the long windows on the dashboard still show what was spent.

## Things a fresh playground shows that production would not

A new Prometheus has no history, so every window, 3 days included, reads the same few minutes of data. A fast burn therefore also satisfies the ticket windows after their `for: 15m`. Alertmanager holds the ticket back while the page fires (inhibition: same `slo` and `env`), and sends it when the page clears. With real history the ticket windows would not be reached by a short burn at all; the [promtool tests](../tests/rules) start every ticket scenario with three days of healthy history for that reason.

Budget panels update every 5 minutes: the 30-day window averages 5-minute points ([ADR 0001](adr/0001-slos-as-code-generator.md)).

## On the live demo

The live box runs the same rules and dashboard but no simulator and no Alertmanager ([ADR 0004](adr/0004-live-footprint.md)); its SLIs come from real traffic. To give a quiet environment a steady trickle of read-only requests:

```bash
node tools/burn/loadgen.mjs --base https://course-dev.demos.bitsaway.com --rps 0.5 --minutes 30
```

It only sends GETs (home page, course list, one course), is capped at 2 requests per second, and prints a line a minute. It does not inject faults: breaking a shared server on purpose is a decision for whoever runs it, not a script default.
