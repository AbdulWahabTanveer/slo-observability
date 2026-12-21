// Loads slo/*.yaml and rejects anything the rest of the generator would turn into a wrong rule.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

const UNITS = { m: 60, h: 3600, d: 86400 };
const DURATION = /^(\d+)([mhd])$/;
const NAME = /^[a-z][a-z0-9-]{0,62}$/;
const ALERT = /^[A-Z][A-Za-z0-9]{2,80}$/;
const WINDOW = '{{.window}}';

export class SpecError extends Error {}

export function seconds(duration) {
  const m = DURATION.exec(String(duration));
  if (!m) throw new SpecError(`"${duration}" is not a duration like 5m, 6h or 30d`);
  return Number(m[1]) * UNITS[m[2]];
}

// 99.9 -> 0.001 without the float noise of 1 - 0.999 (0.0010000000000000009).
export function budgetOf(objective) {
  return Number(((100 - objective) / 100).toPrecision(10));
}

function need(cond, msg) {
  if (!cond) throw new SpecError(msg);
}

function checkWindows(kind, block) {
  need(block && Array.isArray(block.windows) && block.windows.length > 0, `alerting.${kind}.windows needs at least one window pair`);
  seconds(block.for);
  for (const w of block.windows) {
    need(seconds(w.short) < seconds(w.long), `alerting.${kind}: short window ${w.short} must be shorter than ${w.long}`);
    need(typeof w.factor === 'number' && w.factor > 0, `alerting.${kind}: factor must be a positive number`);
  }
}

export function validate(spec, { runbookDir } = {}) {
  need(spec && typeof spec === 'object', 'the spec is empty');
  need(NAME.test(spec.service ?? ''), 'service must be a lowercase name');
  seconds(spec.period);
  need(spec.links?.runbooks?.startsWith('https://'), 'links.runbooks must be an https URL');
  need(spec.links?.dashboard?.startsWith('https://'), 'links.dashboard must be an https URL');
  need(Array.isArray(spec.signal?.envs), 'signal.envs must list the environments whose SLOs must always have data');
  seconds(spec.signal.for);
  checkWindows('page', spec.alerting?.page);
  checkWindows('ticket', spec.alerting?.ticket);
  for (const w of [...spec.alerting.page.windows, ...spec.alerting.ticket.windows]) {
    need(seconds(w.long) <= seconds(spec.period), `window ${w.long} is longer than the ${spec.period} period`);
  }

  need(Array.isArray(spec.slos) && spec.slos.length > 0, 'slos must list at least one SLO');
  const names = new Set(), alerts = new Set();
  for (const slo of spec.slos) {
    const where = `slo ${slo.name ?? '(unnamed)'}`;
    need(NAME.test(slo.name ?? ''), `${where}: name must be lowercase letters, digits and dashes`);
    need(!names.has(slo.name), `${where}: duplicate name`);
    names.add(slo.name);
    need(ALERT.test(slo.alert ?? ''), `${where}: alert must be a CamelCase alert name`);
    need(!alerts.has(slo.alert), `${where}: alert name ${slo.alert} is already used`);
    alerts.add(slo.alert);
    need(slo.title && slo.description, `${where}: title and description are required`);
    need(typeof slo.objective === 'number' && slo.objective > 50 && slo.objective < 100,
      `${where}: objective is a percentage between 50 and 100, e.g. 99.9`);
    need(/^[a-z0-9-]+\.md$/.test(slo.runbook ?? ''), `${where}: runbook must be a file name in docs/runbooks`);
    if (runbookDir) need(existsSync(join(runbookDir, slo.runbook)), `${where}: docs/runbooks/${slo.runbook} does not exist`);

    const sli = slo.sli ?? {};
    need(typeof sli.total === 'string', `${where}: sli.total is required`);
    need((typeof sli.errors === 'string') !== (typeof sli.good === 'string'), `${where}: give exactly one of sli.errors and sli.good`);
    for (const [key, q] of Object.entries(sli)) {
      need(q.includes(WINDOW), `${where}: sli.${key} must use ${WINDOW} for the rate window`);
      need(/\bby\s*\(\s*env\s*\)/.test(q), `${where}: sli.${key} must be aggregated by (env)`);
    }
  }
  return spec;
}

export function loadSpec(file, opts) {
  return validate(parse(readFileSync(file, 'utf8')), opts);
}

export const fill = (query, window) => query.trim().replaceAll(WINDOW, window);
