# Break it on purpose

`make playground-up` starts everything on 127.0.0.1. You need Docker and Node 24.

| | |
|---|---|
| Dashboard | http://localhost:3000/d/slo-overview |
| Alert states | http://localhost:9090/alerts |
| Grouping and inhibition | http://localhost:9093 |
| Who was notified | `docker compose -f playground/compose.yaml logs -f sink` |

Then `node tools/burn/burn.mjs <fault>`, with `--env dev` or `--minutes 10` if you like. `heal` stops it.

| Fault | What happens |
|---|---|
| `fast-burn` | 20% of API requests fail. API and web availability page within two or three minutes. |
| `db-down` | Every API request fails. Same, sooner. |
| `latency` | 30% of requests take 800 ms longer. Only the latency SLO pages. |
| `web-outage` | Half the pages fail at the ingress. Only the web SLO pages. |
| `slow-burn` | 0.5% of requests fail. A ticket after 15 to 20 minutes. The noise can push it over the 6x page line for a moment. |

In dev the same faults only reach chat.

A new Prometheus has no history, so all windows see the same few minutes and tickets open far too early. With three healthy days behind it, `slow-burn` takes about 14 hours. The unit tests start from there.

After `heal`, a page clears in 5 minutes for the 1h/5m pair and 30 for 6h/30m. `make playground-down` deletes everything.

## Traffic for a quiet site

```bash
node tools/burn/loadgen.mjs --base https://course-dev.demos.bitsaway.com --rps 0.5 --minutes 30
```

GET requests only, at most two a second.
