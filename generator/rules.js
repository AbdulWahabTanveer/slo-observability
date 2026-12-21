// Turns the spec into Prometheus rule groups: one group per SLO, recording rules first, then alerts.
//
// Recorded series (all carry `slo` and `env`):
//   slo:sli_requests:rate5m           eligible events per second
//   slo:sli_errors:rate5m             bad events per second (0, not absent, when nothing failed)
//   slo:sli_error:ratio_rate<window>  bad / eligible over each alert window and the SLO period
//   slo:error_budget_remaining:ratio  1 = untouched, 0 = spent, below 0 = overspent (over the period)
//   slo:objective:ratio               the objective, so dashboards need no constants (no env label)
//
// Windows up to RAW_MAX are computed from the raw counters. Longer ones (1d, 3d, the 30d period)
// average the recorded 5m rates, read every 5m (`[30d:5m]`), so the 5m windows tile the period:
// one series per SLO and env and 8640 points for 30 days, instead of every raw series at full
// resolution. That keeps long windows cheap on a small Prometheus. See docs/adr/0001.
import { seconds, budgetOf, fill } from './spec.js';

export const RAW_MAX = seconds('6h');

const sel = (slo, extra = '') => `{slo="${slo.name}"${extra}}`;
const num = (n) => String(Number(n.toPrecision(10)));

export function windowsOf(spec) {
  const all = new Set(['5m', spec.period]);
  for (const kind of ['page', 'ticket']) {
    for (const w of spec.alerting[kind].windows) { all.add(w.long); all.add(w.short); }
  }
  return [...all].sort((a, b) => seconds(a) - seconds(b));
}

const indent = (text) => text.split('\n').map((l) => `  ${l}`).join('\n');

function errorsQuery(slo, window) {
  const total = fill(slo.sli.total, window);
  if (slo.sli.good) return `clamp_min(\n  ${total}\n  -\n  ${fill(slo.sli.good, window)},\n  0\n)`;
  // A counter labelled status="500" exists only after the first 500, so "no errors" would
  // otherwise be "no data". `or 0 * total` keeps the ratio at 0 instead.
  return `${fill(slo.sli.errors, window)}\nor\n0 * ${total}`;
}

function ratioRule(slo, window) {
  const record = `slo:sli_error:ratio_rate${window}`;
  const labels = { slo: slo.name };
  if (window === '5m') {
    return { record, expr: `slo:sli_errors:rate5m${sel(slo)}\n/\nslo:sli_requests:rate5m${sel(slo)}`, labels };
  }
  if (seconds(window) <= RAW_MAX) {
    const errors = slo.sli.good ? errorsQuery(slo, window) : `(\n${indent(errorsQuery(slo, window))}\n)`;
    return { record, expr: `${errors}\n/\n${fill(slo.sli.total, window)}`, labels };
  }
  return {
    record,
    expr: `avg_over_time(slo:sli_errors:rate5m${sel(slo)}[${window}:5m])\n/\navg_over_time(slo:sli_requests:rate5m${sel(slo)}[${window}:5m])`,
    labels,
  };
}

function burnCondition(slo, budget, pairs) {
  return pairs.map(({ long, short, factor }) => [
    '(',
    `  slo:sli_error:ratio_rate${long}${sel(slo)} > (${num(factor)} * ${num(budget)})`,
    '  and',
    `  slo:sli_error:ratio_rate${short}${sel(slo)} > (${num(factor)} * ${num(budget)})`,
    ')',
  ].join('\n')).join('\nor\n');
}

function burnAlert(spec, slo, severity) {
  const budget = budgetOf(slo.objective);
  const { for: wait, windows } = spec.alerting[severity];
  const speed = severity === 'page' ? 'fast' : 'steadily';
  const pairs = windows.map((w) => `${w.long}/${w.short} at ${num(w.factor)}x`).join(', ');
  return {
    alert: slo.alert,
    expr: burnCondition(slo, budget, windows),
    for: wait,
    labels: { severity, slo: slo.name, service: spec.service },
    annotations: {
      summary: `{{ $labels.env }}: ${slo.title} is burning its error budget ${speed}`,
      description:
        `Error ratio over the long window is {{ $value | humanizePercentage }}; the objective allows ${num(budget * 100)}%. ` +
        `Fires on ${pairs} of the ${spec.period} budget.`,
      runbook_url: `${spec.links.runbooks}/${slo.runbook}`,
      dashboard: `${spec.links.dashboard}?var-env={{ $labels.env }}`,
    },
  };
}

function signalAlerts(spec, slo) {
  return spec.signal.envs.map((env) => ({
    alert: 'SLOSignalMissing',
    expr: `absent(slo:sli_requests:rate5m${sel(slo, `, env="${env}"`)})`,
    for: spec.signal.for,
    labels: { severity: 'page', slo: slo.name, service: spec.service, env },
    annotations: {
      summary: `${env}: no data for the ${slo.title} SLO`,
      description:
        `slo:sli_requests:rate5m{slo="${slo.name}"} has had no samples for ${spec.signal.for}, so the burn-rate ` +
        'alerts for this SLO cannot fire. Either the service is down or it is no longer scraped.',
      runbook_url: `${spec.links.runbooks}/slo-signal-missing.md`,
    },
  }));
}

export function ruleGroups(spec) {
  const windows = windowsOf(spec);
  return spec.slos.map((slo) => {
    const budget = budgetOf(slo.objective);
    const labels = { slo: slo.name };
    return {
      name: `slo-${slo.name}`,
      rules: [
        { record: 'slo:sli_requests:rate5m', expr: fill(slo.sli.total, '5m'), labels },
        { record: 'slo:sli_errors:rate5m', expr: errorsQuery(slo, '5m'), labels },
        ...windows.map((w) => ratioRule(slo, w)),
        {
          record: 'slo:error_budget_remaining:ratio',
          expr: `1 - slo:sli_error:ratio_rate${spec.period}${sel(slo)} / ${num(budget)}`,
          labels,
        },
        { record: 'slo:objective:ratio', expr: `vector(${num(slo.objective / 100)})`, labels },
        burnAlert(spec, slo, 'page'),
        burnAlert(spec, slo, 'ticket'),
        ...signalAlerts(spec, slo),
      ],
    };
  });
}
