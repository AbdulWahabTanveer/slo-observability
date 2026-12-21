// Unit tests for the generator: the spec is checked, thresholds are exact, and every output parses.
// The rules themselves are tested by promtool (tests/rules); these tests cover the code that writes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parse, parseAllDocuments } from 'yaml';
import { loadSpec, validate, budgetOf, seconds, SpecError } from '../generator/spec.js';
import { ruleGroups, windowsOf } from '../generator/rules.js';
import { dashboard } from '../generator/dashboard.js';
import { outputs } from '../generator/outputs.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const specFile = join(root, 'slo/course-platform.yaml');
const spec = loadSpec(specFile, { runbookDir: join(root, 'docs/runbooks') });
const fresh = () => structuredClone(parse(readFileSync(specFile, 'utf8')));

test('budgets are exact decimals, not float noise', () => {
  assert.equal(budgetOf(99.9), 0.001);
  assert.equal(budgetOf(99.5), 0.005);
  assert.equal(budgetOf(99), 0.01);
  assert.equal(budgetOf(99.95), 0.0005);
});

test('durations', () => {
  assert.equal(seconds('5m'), 300);
  assert.equal(seconds('6h'), 21600);
  assert.equal(seconds('30d'), 2592000);
  assert.throws(() => seconds('5 minutes'), SpecError);
});

test('every window an alert uses is recorded, plus 5m and the period', () => {
  assert.deepEqual(windowsOf(spec), ['5m', '30m', '1h', '2h', '6h', '1d', '3d', '30d']);
  for (const group of ruleGroups(spec)) {
    const recorded = new Set(group.rules.filter((r) => r.record).map((r) => r.record));
    for (const r of group.rules.filter((x) => x.alert)) {
      for (const m of r.expr.matchAll(/slo:sli_error:ratio_rate(\w+)/g)) assert.ok(recorded.has(m[0]), `${group.name}: ${m[0]} is used but not recorded`);
    }
  }
});

test('page and ticket thresholds follow factor x budget (SRE workbook table)', () => {
  const [availability] = ruleGroups(spec);
  const page = availability.rules.find((r) => r.labels?.severity === 'page' && r.alert === 'CourseApiAvailabilityBurn');
  assert.match(page.expr, /ratio_rate1h\{slo="api-availability"\} > \(14\.4 \* 0\.001\)/);
  assert.match(page.expr, /ratio_rate5m\{slo="api-availability"\} > \(14\.4 \* 0\.001\)/);
  assert.match(page.expr, /ratio_rate6h\{slo="api-availability"\} > \(6 \* 0\.001\)/);
  assert.match(page.expr, /ratio_rate30m\{slo="api-availability"\} > \(6 \* 0\.001\)/);
  const ticket = availability.rules.find((r) => r.labels?.severity === 'ticket');
  assert.match(ticket.expr, /ratio_rate1d\{slo="api-availability"\} > \(3 \* 0\.001\)/);
  assert.match(ticket.expr, /ratio_rate3d\{slo="api-availability"\} > \(1 \* 0\.001\)/);
  assert.equal(page.for, '2m');
  assert.equal(ticket.for, '15m');
});

test('short windows read raw counters; long windows average the recorded 5m rates', () => {
  const [availability] = ruleGroups(spec);
  const byName = Object.fromEntries(availability.rules.filter((r) => r.record).map((r) => [r.record, r.expr]));
  assert.match(byName['slo:sli_error:ratio_rate6h'], /http_request_duration_seconds_count\{[^}]*\}\[6h\]/);
  assert.match(byName['slo:sli_error:ratio_rate3d'], /avg_over_time\(slo:sli_errors:rate5m\{slo="api-availability"\}\[3d:5m\]\)/);
  assert.doesNotMatch(byName['slo:sli_error:ratio_rate30d'], /http_request_duration_seconds/);
});

test('an SLI with no errors yet reads 0, not absent', () => {
  const [availability] = ruleGroups(spec);
  const errors = availability.rules.find((r) => r.record === 'slo:sli_errors:rate5m');
  assert.match(errors.expr, /\nor\n0 \* sum by \(env\)/);
});

test('every alert links a runbook that exists', () => {
  for (const group of ruleGroups(spec)) {
    for (const r of group.rules.filter((x) => x.alert)) {
      const url = r.annotations.runbook_url;
      assert.ok(url.startsWith(spec.links.runbooks), url);
      assert.ok(existsSync(join(root, 'docs/runbooks', url.split('/').pop())), `${url} has no file`);
    }
  }
});

test('the signal-missing alert covers only the environments listed', () => {
  const missing = ruleGroups(spec).flatMap((g) => g.rules).filter((r) => r.alert === 'SLOSignalMissing');
  assert.equal(missing.length, spec.slos.length * spec.signal.envs.length);
  assert.ok(missing.every((r) => r.labels.env === 'prod'));
});

test('the spec is rejected when it would produce a wrong rule', () => {
  const cases = [
    [(s) => { s.slos[0].sli.good = s.slos[0].sli.total; }, /exactly one of sli.errors and sli.good/],
    [(s) => { s.slos[0].sli.total = 'sum(rate(x[5m]))'; }, /\{\{\.window\}\}/],
    [(s) => { s.slos[0].sli.errors = s.slos[0].sli.errors.replace('by (env)', ''); }, /by \(env\)/],
    [(s) => { s.slos[0].objective = 100; }, /objective/],
    [(s) => { s.slos[1].name = s.slos[0].name; }, /duplicate name/],
    [(s) => { s.slos[1].alert = s.slos[0].alert; }, /already used/],
    [(s) => { s.alerting.page.windows[0].short = '2h'; }, /must be shorter/],
    [(s) => { s.alerting.ticket.windows[1].long = '60d'; }, /longer than the 30d period/],
    [(s) => { s.slos[0].runbook = 'nope.md'; }, /does not exist/],
  ];
  for (const [mutate, message] of cases) {
    const s = fresh();
    mutate(s);
    assert.throws(() => validate(s, { runbookDir: join(root, 'docs/runbooks') }), message);
  }
});

test('dashboard: every query uses the prometheus datasource and panels do not overlap', () => {
  const board = dashboard(spec);
  const ids = new Set();
  const cells = new Set();
  for (const p of board.panels) {
    assert.ok(!ids.has(p.id), `duplicate panel id ${p.id}`);
    ids.add(p.id);
    if (p.type !== 'text' && p.type !== 'row') {
      assert.deepEqual(p.datasource, { type: 'prometheus', uid: 'prometheus' }, p.title);
      for (const t of p.targets) assert.equal(t.datasource.uid, 'prometheus');
    }
    const { x, y, w, h } = p.gridPos;
    assert.ok(x + w <= 24, `${p.title} is wider than the grid`);
    for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) {
      assert.ok(!cells.has(`${i},${j}`), `${p.title} overlaps another panel at ${i},${j}`);
      cells.add(`${i},${j}`);
    }
  }
});

test('every generated file parses, and the copies stay identical', () => {
  const files = outputs(spec);
  const rules = parse(files['rules/slo-rules.yml']);
  const crd = parse(files['deploy/kubernetes/prometheusrule.yaml']);
  const live = parse(files['live/prometheus-slo.yaml']);
  assert.deepEqual(crd.spec.groups, rules.groups);
  assert.deepEqual(live.serverFiles['slo_rules.yml'].groups, rules.groups);
  assert.ok(live.serverFiles['prometheus.yml'].rule_files.includes('/etc/config/slo_rules.yml'));

  const board = JSON.parse(files['dashboards/slo-overview.json']);
  const cm = parseAllDocuments(files['deploy/kubernetes/grafana-dashboards.yaml'])[0].toJS();
  assert.deepEqual(JSON.parse(cm.data['slo-overview.json']), board);
  const grafana = parse(files['live/grafana-slo.yaml']);
  assert.deepEqual(JSON.parse(grafana.dashboards.default['slo-overview'].json), board);
});
