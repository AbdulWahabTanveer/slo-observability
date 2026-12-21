#!/usr/bin/env node
// Reads the prometheus and grafana charts as rendered with the live overlay (scripts/validate-live.sh)
// and checks what the live box would actually load:
// - the Prometheus ConfigMap has slo_rules.yml, rule_files lists it, and every listed file exists
// - slo_rules.yml holds exactly the groups in rules/slo-rules.yml
// - the chart's scrape configs and, when the base values were given, the existing rules survive
// - the Grafana "default" provider ConfigMap has slo-overview.json equal to dashboards/slo-overview.json
// It writes the Prometheus config files to .out/live/etc-config for promtool.
// Usage: node scripts/check-live.mjs <prometheus.yaml> <grafana.yaml> [--with-base]
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, parseAllDocuments } from 'yaml';
import { isDeepStrictEqual } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [promFile, grafanaFile] = process.argv.slice(2);
const withBase = process.argv.includes('--with-base');
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };

const docs = (file) => parseAllDocuments(readFileSync(file, 'utf8')).map((d) => d.toJS()).filter(Boolean);
const configMap = (all, name) => all.find((d) => d.kind === 'ConfigMap' && d.metadata?.name === name);

const prom = configMap(docs(promFile), 'prometheus-server');
need(prom, 'no prometheus-server ConfigMap in the rendered chart');
if (prom) {
  const out = join(root, '.out/live/etc-config');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [key, value] of Object.entries(prom.data)) writeFileSync(join(out, key), value);

  const config = parse(prom.data['prometheus.yml']);
  need(config.rule_files?.includes('/etc/config/slo_rules.yml'), 'rule_files does not load /etc/config/slo_rules.yml');
  for (const f of config.rule_files ?? []) need(f.replace('/etc/config/', '') in prom.data, `rule_files lists ${f}, which is not in the ConfigMap`);
  const jobs = (config.scrape_configs ?? []).map((j) => j.job_name);
  need(jobs.includes('kubernetes-pods'), `the chart's scrape configs were lost (jobs: ${jobs.join(', ') || 'none'})`);

  const expected = parse(readFileSync(join(root, 'rules/slo-rules.yml'), 'utf8')).groups;
  need(isDeepStrictEqual(parse(prom.data['slo_rules.yml'] ?? '{}').groups, expected), 'slo_rules.yml differs from rules/slo-rules.yml');
  if (withBase) {
    const existing = parse(prom.data['recording_rules.yml'] ?? '{}').groups?.map((g) => g.name) ?? [];
    need(existing.includes('course-platform'), 'the existing course-platform recording rules were lost');
  }
  console.log(`prometheus: rule_files ${config.rule_files.join(', ')}; ${jobs.length} scrape jobs`);
}

const grafana = configMap(docs(grafanaFile), 'grafana-dashboards-default');
need(grafana, 'no grafana-dashboards-default ConfigMap in the rendered chart');
if (grafana) {
  const board = JSON.parse(readFileSync(join(root, 'dashboards/slo-overview.json'), 'utf8'));
  need(grafana.data['slo-overview.json'], 'slo-overview.json is not in the default dashboard provider');
  if (grafana.data['slo-overview.json']) need(isDeepStrictEqual(JSON.parse(grafana.data['slo-overview.json']), board), 'slo-overview.json differs from dashboards/slo-overview.json');
  if (withBase) need(grafana.data['course-platform.json'], 'the existing course-platform dashboard was lost');
  console.log(`grafana: default provider dashboards ${Object.keys(grafana.data).join(', ')}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('live overlay ok');
