# Error budget policy

An SLO is only useful if missing it changes what the team does. This policy says what changes, and who decides. It applies per SLO and per environment; prod is what counts, the other environments use it as a rehearsal.

The budget is `1 - objective` over a rolling 30 days: 0.1% of API requests, 1% of slow API requests, 0.5% of failed page loads ([catalog](slo-catalog.md)). "Remaining" is the dashboard's *Error budget remaining* panel, `slo:error_budget_remaining:ratio`.

## The levels

| Budget remaining | State | What happens |
|---|---|---|
| more than 50% | Normal | Ship as usual. Spending budget on risky but valuable changes is what it is for. |
| 25% to 50% | Caution | Each release states its rollback plan in the PR. Known reliability bugs move up the backlog. |
| 0% to 25% | Protect | Only fixes, reliability work and security patches go to prod. Feature work continues in dev and waits behind a flag or on a branch. The owner of the SLO reviews every prod deploy. |
| below 0% | Frozen | Prod changes are limited to fixes for the cause of the overspend and urgent security patches, until the budget is back above 0% *and* a postmortem has been written. |

The levels move with the rolling window, so a freeze ends on its own as bad days fall out of the 30 days, unless the problem is still there.

## Single incidents

Independent of the level:

- An incident that spends **more than 20%** of a budget gets a written postmortem (timeline, cause, what detected it and how fast, what would have prevented it), reviewed in the next team meeting.
- An incident that spends **more than 5%** gets a short write-up in the ticket.
- The fix from a postmortem is planned work with an owner and a date, not a wish.

## When the SLO is the problem

The budget is a tool, not a target:

- If the SLO burns but users did not notice, the SLI or the objective is wrong. Change it in `slo/course-platform.yaml` with an ADR note, rather than ignoring the alert.
- If users complain while the SLO is green, it measures the wrong thing. Add or change an SLI.
- An outage caused by a dependency outside our control (cloud provider, DNS) still counts. The budget measures what users got, not whose fault it was. Whether to freeze over it is the SLO owner's call, written down in the ticket.

## Who decides

- **SLO owner** (the team that runs the service): sets the objective, declares the levels, approves exceptions.
- **Exceptions** (shipping during Protect or Frozen) need the SLO owner's approval in the PR, with the reason. A security fix never needs one.
- The policy itself is reviewed every quarter with the SLOs: are the objectives still what users need, and did the levels change behaviour?
