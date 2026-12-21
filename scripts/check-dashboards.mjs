#!/usr/bin/env node
// Lints every dashboard in dashboards/ without a running Grafana:
// - valid JSON with a uid, a title and panels
// - every panel, query and variable uses the datasource uid "prometheus" (what both Grafanas provision)
// - every slo:* series a query reads is recorded in rules/slo-rules.yml
// - writes each query, with Grafana variables filled in, to .out/dashboard-queries.yml as a rule
//   file, so `promtool check rules` can parse the PromQL (scripts/test-rules.sh does that).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, stringify } from 'yaml';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const recorded = new Set(parse(readFileSync(join(root, 'rules/slo-rules.yml'), 'utf8')).groups
  .flatMap((g) => g.rules).filter((r) => r.record).map((r) => r.record));
const VARS = { $env: 'prod', $__rate_interval: '5m', $__interval: '1m', $__range: '1h' };

const problems = [];
const rules = [];
for (const file of readdirSync(join(root, 'dashboards')).filter((f) => f.endsWith('.json'))) {
  let board;
  try {
    board = JSON.parse(readFileSync(join(root, 'dashboards', file), 'utf8'));
  } catch (err) {
    problems.push(`${file}: not valid JSON (${err.message})`);
    continue;
  }
  const where = (p) => `${file}: panel ${p.id} "${p.title}"`;
  if (!board.uid || !board.title || !Array.isArray(board.panels)) problems.push(`${file}: needs uid, title and panels`);
  for (const v of board.templating?.list ?? []) {
    if (v.type === 'query' && v.datasource?.uid !== 'prometheus') problems.push(`${file}: variable ${v.name} does not use datasource uid prometheus`);
  }
  for (const p of board.panels) {
    if (p.type === 'row' || p.type === 'text') continue;
    if (p.datasource?.uid !== 'prometheus') problems.push(`${where(p)}: datasource uid is not prometheus`);
    if (!p.targets?.length) problems.push(`${where(p)}: has no queries`);
    for (const t of p.targets ?? []) {
      if (t.datasource && t.datasource.uid !== 'prometheus') problems.push(`${where(p)} ${t.refId}: datasource uid is not prometheus`);
      if (!t.expr) { problems.push(`${where(p)} ${t.refId}: empty query`); continue; }
      for (const [name] of t.expr.matchAll(/\bslo:[a-z_]+:[a-z0-9_]+/g)) {
        if (!recorded.has(name)) problems.push(`${where(p)}: reads ${name}, which no rule records`);
      }
      let expr = t.expr;
      for (const [k, v] of Object.entries(VARS)) expr = expr.replaceAll(k, v);
      rules.push({ record: `dashboard:panel_${p.id}:${t.refId.toLowerCase()}`, expr });
    }
  }
}

mkdirSync(join(root, '.out'), { recursive: true });
writeFileSync(join(root, '.out/dashboard-queries.yml'), stringify({ groups: [{ name: 'dashboard-queries', rules }] }, { lineWidth: 0 }));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`dashboards ok: ${rules.length} queries written to .out/dashboard-queries.yml for promtool`);
