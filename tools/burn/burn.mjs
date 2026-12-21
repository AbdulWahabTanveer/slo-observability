#!/usr/bin/env node
// Burns an error budget on purpose in the playground, by switching on a fault in the simulator.
//   node tools/burn/burn.mjs <scenario> [--env prod] [--minutes 30] [--url http://localhost:9300]
//   node tools/burn/burn.mjs status | heal
// What each scenario should do with the rules in rules/slo-rules.yml is in docs/game-day.md.
const SCENARIOS = {
  'fast-burn': { what: '20% of API requests fail', api: { errorRate: 0.2 } },
  'slow-burn': { what: '0.5% of API requests fail (5x the budget rate)', api: { errorRate: 0.005 } },
  latency: { what: '30% of API requests take an extra 800 ms', api: { slowRate: 0.3, slowMs: 800 } },
  'web-outage': { what: 'half of the web pages fail at the ingress; the API is fine', web: { errorRate: 0.5 } },
  'db-down': { what: 'every API request fails, so every page fails too', api: { errorRate: 1 } },
};

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const scenario = args[0];
const base = opt('url', 'http://localhost:9300');
const env = opt('env', 'prod');
const minutes = Number(opt('minutes', 30));

async function call(method, path, body) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

if (scenario === 'status') {
  console.log(JSON.stringify(await call('GET', '/faults'), null, 2));
} else if (scenario === 'heal') {
  await call('DELETE', '/faults');
  console.log('all faults cleared');
} else if (SCENARIOS[scenario]) {
  const { what, api = {}, web = {} } = SCENARIOS[scenario];
  await call('PUT', `/faults/${env}`, { api, web, minutes });
  console.log(`${scenario} in ${env} for ${minutes} min: ${what}.`);
  console.log('Watch Grafana at http://localhost:3000/d/slo-overview, Prometheus alerts at http://localhost:9090/alerts,');
  console.log('and what Alertmanager sends with `docker compose -f playground/compose.yaml logs -f sink`.');
} else {
  console.error(`usage: burn.mjs <${Object.keys(SCENARIOS).join('|')}|status|heal> [--env prod] [--minutes 30] [--url ${base}]`);
  for (const [name, s] of Object.entries(SCENARIOS)) console.error(`  ${name.padEnd(11)} ${s.what}`);
  process.exit(2);
}
