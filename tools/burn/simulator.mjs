#!/usr/bin/env node
// Traffic simulator for the playground. It generates requests in-process, with no real HTTP calls, and
// exposes the same series the course platform does, so the real SLO rules and dashboards work on it:
//   http_request_duration_seconds{app="course-api", env, route, method, status}   (prom-client, API)
//   traefik_service_requests_total{service="course-<env>-...-web-http@kubernetes", code, ...}   (Traefik)
// Faults are switched on over HTTP (tools/burn/burn.mjs does it for you):
//   GET    /faults                    current faults per environment
//   PUT    /faults/<env>              {"api": {"errorRate": 0.2, "slowRate": 0, "slowMs": 800},
//                                      "web": {"errorRate": 0}, "minutes": 30}
//   DELETE /faults                    clear everything
// A failing API also fails the web pages that call it, as in the real app.
// No dependencies; Node.js 24.
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 9300);
const ENVS = (process.env.ENVS ?? 'prod,dev').split(',');
const RPS = Number(process.env.RPS ?? 5); // API requests per second per environment; web gets half
const API_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5]; // as in app/api/src/metrics.js
const TRAEFIK_BUCKETS = [0.1, 0.3, 1.2, 5]; // Traefik v3 defaults
const ROUTES = [['courses', 'GET', 0.5], ['course', 'GET', 0.35], ['enroll', 'POST', 0.1], ['info', 'GET', 0.05]];

const faults = Object.fromEntries(ENVS.map((e) => [e, null]));
const histograms = new Map(); // key -> { labels, buckets[], sum, count }
const counters = new Map();

function observe(store, name, labels, seconds, bounds) {
  const key = `${name}${JSON.stringify(labels)}`;
  let h = store.get(key);
  if (!h) { h = { name, labels, bounds, buckets: bounds.map(() => 0), sum: 0, count: 0 }; store.set(key, h); }
  bounds.forEach((b, i) => { if (seconds <= b) h.buckets[i] += 1; });
  h.sum += seconds;
  h.count += 1;
}

function inc(name, labels) {
  const key = `${name}${JSON.stringify(labels)}`;
  const c = counters.get(key) ?? { name, labels, value: 0 };
  c.value += 1;
  counters.set(key, c);
}

// Log-normal-ish latency around 30 ms, with a tail; slow requests get slowMs on top.
const latency = () => Math.exp(Math.log(0.03) + 0.6 * (Math.random() + Math.random() + Math.random() - 1.5));
const pick = () => { let r = Math.random(); for (const route of ROUTES) { r -= route[2]; if (r <= 0) return route; } return ROUTES[0]; };
const active = (env) => {
  const f = faults[env];
  if (f && f.until < Date.now()) faults[env] = null;
  return faults[env] ?? { api: {}, web: {} };
};

function apiRequest(env) {
  const f = active(env).api ?? {};
  const [route, method] = pick();
  const failed = Math.random() < (f.errorRate ?? 0);
  let status = method === 'POST' ? 201 : 200;
  if (failed) status = 500;
  else if (route === 'course' && Math.random() < 0.03) status = 404; // unknown slugs: not an error
  let seconds = latency();
  if (Math.random() < (f.slowRate ?? 0)) seconds += (f.slowMs ?? 800) / 1000;
  observe(histograms, 'http_request_duration_seconds', { app: 'course-api', env, route, method, status: String(status) }, seconds, API_BUCKETS);
  return { failed, seconds };
}

function webRequest(env) {
  const f = active(env).web ?? {};
  const api = apiRequest(env); // every page render calls the API once
  const failed = api.failed || Math.random() < (f.errorRate ?? 0);
  const code = failed ? '502' : '200';
  const service = `course-${env}-course-course-platform-web-http@kubernetes`;
  inc('traefik_service_requests_total', { code, method: 'GET', protocol: 'http', service });
  observe(histograms, 'traefik_service_request_duration_seconds', { code, method: 'GET', protocol: 'http', service }, api.seconds + latency(), TRAEFIK_BUCKETS);
}

let carry = 0;
setInterval(() => {
  carry += RPS;
  const n = Math.floor(carry);
  carry -= n;
  for (const env of ENVS) {
    for (let i = 0; i < n; i++) apiRequest(env);
    for (let i = 0; i < Math.round(n / 2); i++) webRequest(env);
  }
}, 1000);

const fmt = (labels) => `{${Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(',')}}`;
function exposition() {
  const lines = [];
  const typed = new Set();
  for (const h of histograms.values()) {
    if (!typed.has(h.name)) { lines.push(`# TYPE ${h.name} histogram`); typed.add(h.name); }
    h.bounds.forEach((b, i) => lines.push(`${h.name}_bucket${fmt({ ...h.labels, le: String(b) })} ${h.buckets[i]}`));
    lines.push(`${h.name}_bucket${fmt({ ...h.labels, le: '+Inf' })} ${h.count}`);
    lines.push(`${h.name}_sum${fmt(h.labels)} ${h.sum}`);
    lines.push(`${h.name}_count${fmt(h.labels)} ${h.count}`);
  }
  for (const c of counters.values()) {
    if (!typed.has(c.name)) { lines.push(`# TYPE ${c.name} counter`); typed.add(c.name); }
    lines.push(`${c.name}${fmt(c.labels)} ${c.value}`);
  }
  return `${lines.join('\n')}\n`;
}

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type });
  res.end(type === 'application/json' ? `${JSON.stringify(body)}\n` : body);
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  if (req.method === 'GET' && url.pathname === '/metrics') return send(res, 200, exposition(), 'text/plain; version=0.0.4');
  if (req.method === 'GET' && url.pathname === '/faults') return send(res, 200, Object.fromEntries(ENVS.map((e) => [e, active(e)])));
  if (req.method === 'DELETE' && url.pathname === '/faults') {
    for (const e of ENVS) faults[e] = null;
    console.log(JSON.stringify({ msg: 'faults cleared' }));
    return send(res, 200, { cleared: true });
  }
  const m = /^\/faults\/([a-z]+)$/.exec(url.pathname);
  if (req.method === 'PUT' && m) {
    if (!ENVS.includes(m[1])) return send(res, 404, { error: `unknown env ${m[1]}` });
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const f = JSON.parse(body || '{}');
      const minutes = Math.min(Number(f.minutes ?? 30), 24 * 60);
      faults[m[1]] = { api: f.api ?? {}, web: f.web ?? {}, until: Date.now() + minutes * 60_000 };
      console.log(JSON.stringify({ msg: 'fault set', env: m[1], ...faults[m[1]] }));
      return send(res, 200, faults[m[1]]);
    } catch {
      return send(res, 400, { error: 'body must be JSON' });
    }
  }
  return send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log(JSON.stringify({ msg: 'simulator listening', port: PORT, envs: ENVS, rps: RPS })));
