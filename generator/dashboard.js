// Builds the Grafana "SLO overview" dashboard from the spec. Every query reads the recorded
// slo:* series, so the dashboard costs a handful of series lookups however much traffic there is.
import { budgetOf } from './spec.js';
import { windowsOf } from './rules.js';

const DS = { type: 'prometheus', uid: 'prometheus' };
const num = (n) => String(Number(n.toPrecision(10)));

function makeIds() {
  let id = 0;
  return () => ++id;
}

function target(expr, legendFormat, extra = {}) {
  return { refId: '', datasource: DS, expr, legendFormat, ...extra };
}

function withRefIds(targets) {
  return targets.map((t, i) => ({ ...t, refId: String.fromCharCode(65 + i) }));
}

function stat(next, { title, description, x, y, w, h = 4, unit, decimals, steps, expr }) {
  return {
    id: next(), type: 'stat', title, description, datasource: DS,
    gridPos: { x, y, w, h },
    fieldConfig: {
      defaults: { unit, decimals, color: { mode: 'thresholds' }, thresholds: { mode: 'absolute', steps } },
      overrides: [],
    },
    options: { reduceOptions: { calcs: ['lastNotNull'] }, colorMode: 'background', graphMode: 'area', textMode: 'value' },
    targets: withRefIds([target(expr, '')]),
  };
}

function timeseries(next, { title, description, x, y, w, h = 8, unit, decimals, targets, steps, min, max }) {
  const custom = { lineWidth: 2, fillOpacity: 6, spanNulls: true };
  if (steps) custom.thresholdsStyle = { mode: 'dashed' };
  return {
    id: next(), type: 'timeseries', title, description, datasource: DS,
    gridPos: { x, y, w, h },
    fieldConfig: {
      defaults: {
        unit, decimals, min, max, custom,
        ...(steps ? { thresholds: { mode: 'absolute', steps } } : {}),
      },
      overrides: [],
    },
    options: { legend: { displayMode: 'list', placement: 'bottom' }, tooltip: { mode: 'multi' } },
    targets: withRefIds(targets),
  };
}

function overview(spec, next) {
  const text = [
    `Objectives for **${spec.service}**, generated from \`slo/${spec.service}.yaml\` in`,
    '[slo-observability](https://github.com/AbdulWahabTanveer/slo-observability).',
    '',
    `**Error budget**: the share of requests allowed to fail over ${spec.period}. **Burn rate**: how fast it is`,
    `being spent; 1x spends exactly the budget in ${spec.period}, 14.4x spends 2% of it in an hour.`,
    'A page needs a long and a short window both over the line, so it fires fast and clears fast.',
  ].join('\n');
  return [
    {
      id: next(), type: 'text', title: 'How to read this', gridPos: { x: 0, y: 0, w: 8, h: 7 },
      options: { mode: 'markdown', content: text },
    },
    {
      id: next(), type: 'bargauge', title: `Error budget remaining (${spec.period})`, datasource: DS,
      gridPos: { x: 8, y: 0, w: 8, h: 7 },
      fieldConfig: {
        defaults: {
          unit: 'percentunit', min: 0, max: 1, decimals: 1, color: { mode: 'thresholds' },
          thresholds: { mode: 'absolute', steps: [{ color: 'red', value: null }, { color: 'orange', value: 0 }, { color: 'green', value: 0.25 }] },
        },
        overrides: [],
      },
      options: { orientation: 'horizontal', displayMode: 'gradient', showUnfilled: true, reduceOptions: { calcs: ['lastNotNull'] } },
      targets: withRefIds([target('slo:error_budget_remaining:ratio{env="$env"}', '{{slo}}')]),
    },
    {
      id: next(), type: 'table', title: 'Firing SLO alerts', datasource: DS,
      description: 'Alert states as Prometheus evaluates them. Where no Alertmanager runs (the live demo), this is the only place they show.',
      gridPos: { x: 16, y: 0, w: 8, h: 7 },
      targets: withRefIds([target('sum by (alertname, severity, slo, env) (ALERTS{alertstate="firing", slo!=""})', '', { format: 'table', instant: true })]),
      options: { showHeader: true, footer: { show: false } },
      fieldConfig: { defaults: {}, overrides: [] },
      transformations: [{ id: 'organize', options: { excludeByName: { Time: true, Value: true } } }],
    },
  ];
}

function sloRow(spec, slo, next, y0) {
  const budget = budgetOf(slo.objective);
  const s = `slo="${slo.name}", env="$env"`;
  const page = spec.alerting.page.windows;
  const factors = [...new Set([...spec.alerting.ticket.windows, ...page].map((w) => w.factor))].sort((a, b) => a - b);
  const burnSteps = [{ color: 'green', value: null }, ...factors.map((f, i) => ({ color: i === factors.length - 1 ? 'red' : 'orange', value: f }))];
  const longest = page[page.length - 1];
  const panels = [
    { id: next(), type: 'row', title: `${slo.title}: ${num(slo.objective)}% over ${spec.period}`, collapsed: false, gridPos: { x: 0, y: y0, w: 24, h: 1 }, panels: [] },
  ];
  const y = y0 + 1;
  panels.push(
    stat(next, {
      title: `SLI, ${spec.period}`, description: slo.description, x: 0, y, w: 6, unit: 'percentunit', decimals: 3,
      steps: [{ color: 'red', value: null }, { color: 'green', value: Number((slo.objective / 100).toPrecision(10)) }],
      expr: `1 - slo:sli_error:ratio_rate${spec.period}{${s}}`,
    }),
    stat(next, {
      title: 'Error budget remaining', description: `Budget: ${num(budget * 100)}% of eligible events over ${spec.period}.`,
      x: 6, y, w: 6, unit: 'percentunit', decimals: 1,
      steps: [{ color: 'red', value: null }, { color: 'orange', value: 0 }, { color: 'green', value: 0.25 }],
      expr: `slo:error_budget_remaining:ratio{${s}}`,
    }),
    stat(next, {
      title: `Burn rate, ${page[0].long}`, description: `Pages above ${num(page[0].factor)}x (with the ${page[0].short} window).`,
      x: 12, y, w: 6, unit: 'suffix:x', decimals: 1, steps: burnSteps,
      expr: `slo:sli_error:ratio_rate${page[0].long}{${s}} / ${num(budget)}`,
    }),
    stat(next, {
      title: `Burn rate, ${longest.long}`, description: `Pages above ${num(longest.factor)}x (with the ${longest.short} window).`,
      x: 18, y, w: 6, unit: 'suffix:x', decimals: 1, steps: burnSteps,
      expr: `slo:sli_error:ratio_rate${longest.long}{${s}} / ${num(budget)}`,
    }),
    timeseries(next, {
      title: 'Burn rate by window', x: 0, y: y + 4, w: 12, unit: 'suffix:x', decimals: 1, min: 0, steps: burnSteps,
      description: 'Error ratio divided by the budget. Dashed lines are the alert factors.',
      targets: windowsOf(spec).filter((w) => w !== spec.period)
        .map((w) => target(`slo:sli_error:ratio_rate${w}{${s}} / ${num(budget)}`, w)),
    }),
    timeseries(next, {
      title: `Error budget remaining (${spec.period})`, x: 12, y: y + 4, w: 12, unit: 'percentunit', decimals: 1, max: 1,
      steps: [{ color: 'red', value: null }, { color: 'orange', value: 0 }, { color: 'green', value: 0.25 }],
      targets: [target(`slo:error_budget_remaining:ratio{${s}}`, 'remaining')],
    }),
    timeseries(next, {
      title: 'SLI', x: 0, y: y + 12, w: 24, h: 7, unit: 'percentunit', decimals: 3,
      description: `Share of good events. The dashed line is the ${num(slo.objective)}% objective.`,
      steps: [{ color: 'red', value: null }, { color: 'green', value: Number((slo.objective / 100).toPrecision(10)) }],
      targets: [
        target(`1 - slo:sli_error:ratio_rate5m{${s}}`, '5m'),
        target(`1 - slo:sli_error:ratio_rate1h{${s}}`, '1h'),
        target(`sum(slo:sli_requests:rate5m{${s}})`, 'requests/s (right axis)'),
      ],
    }),
  );
  // Traffic on its own axis, so a quiet hour reads as "no data" and not as "all good".
  const sli = panels[panels.length - 1];
  sli.fieldConfig.overrides.push({
    matcher: { id: 'byName', options: 'requests/s (right axis)' },
    properties: [
      { id: 'unit', value: 'reqps' }, { id: 'decimals', value: 2 }, { id: 'min', value: 0 },
      { id: 'custom.axisPlacement', value: 'right' }, { id: 'custom.fillOpacity', value: 0 },
      { id: 'custom.lineStyle', value: { fill: 'dot' } }, { id: 'custom.thresholdsStyle', value: { mode: 'off' } },
    ],
  });
  return { panels, height: 1 + 4 + 8 + 7 };
}

export function dashboard(spec) {
  const next = makeIds();
  const panels = overview(spec, next);
  let y = 7;
  for (const slo of spec.slos) {
    const row = sloRow(spec, slo, next, y);
    panels.push(...row.panels);
    y += row.height;
  }
  return {
    uid: 'slo-overview',
    title: `SLOs: ${spec.service}`,
    description: `Generated from slo/${spec.service}.yaml by npm run generate. Do not edit in Grafana.`,
    tags: [spec.service, 'slo'],
    timezone: 'browser',
    schemaVersion: 41,
    editable: false,
    graphTooltip: 1,
    refresh: '1m',
    time: { from: 'now-24h', to: 'now' },
    links: [
      { title: 'SLO definitions', type: 'link', url: 'https://github.com/AbdulWahabTanveer/slo-observability/blob/main/slo/course-platform.yaml', targetBlank: true },
      { title: 'Runbooks', type: 'link', url: spec.links.runbooks, targetBlank: true },
    ],
    templating: {
      list: [{
        name: 'env', label: 'Environment', type: 'query', datasource: DS,
        query: { query: 'label_values(slo:sli_requests:rate5m, env)', refId: 'env' },
        refresh: 2, includeAll: false, multi: false, sort: 1,
        current: { text: 'prod', value: 'prod' },
      }],
    },
    annotations: { list: [] },
    panels,
  };
}
