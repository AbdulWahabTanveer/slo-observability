#!/usr/bin/env node
// Gentle synthetic traffic against a real deployment of the course platform, so a quiet environment
// still has enough requests for its SLIs to mean something (see docs/adr/0002, "low traffic").
// Read-only: it only sends GETs for the home page, the course list and one course page.
//   node tools/burn/loadgen.mjs --base https://course-dev.demos.bitsaway.com [--rps 0.5] [--minutes 10]
// Prints one line a minute: requests, 5xx, and the slowest response.
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const base = opt('base');
const rps = Math.min(Number(opt('rps', 0.5)), 2); // hard cap: this is a demo, not a load test
const minutes = Number(opt('minutes', 10));
if (!base || !/^https?:\/\//.test(base) || !(rps > 0)) {
  console.error('usage: loadgen.mjs --base https://<host> [--rps 0.5] [--minutes 10]   (rps is capped at 2)');
  process.exit(2);
}

const headers = { 'user-agent': 'slo-observability-loadgen/1.0' };
let slugs = [];
let stats = { requests: 0, errors: 0, slowest: 0 };

async function hit(path) {
  const started = performance.now();
  try {
    const res = await fetch(new URL(path, base), { headers, signal: AbortSignal.timeout(10_000) });
    if (res.status >= 500) stats.errors += 1;
    if (path === '/api/courses' && res.ok) slugs = ((await res.json()).courses ?? []).map((c) => c.slug).filter(Boolean);
    else await res.arrayBuffer();
  } catch {
    stats.errors += 1; // a timeout or refused connection is what a user would see as a failure
  }
  stats.requests += 1;
  stats.slowest = Math.max(stats.slowest, performance.now() - started);
}

function nextPath() {
  const r = Math.random();
  if (r < 0.4 || slugs.length === 0) return r < 0.2 ? '/' : '/api/courses';
  const slug = slugs[Math.floor(Math.random() * slugs.length)];
  return r < 0.7 ? `/courses/${encodeURIComponent(slug)}` : `/api/courses/${encodeURIComponent(slug)}`;
}

console.log(`loadgen: ${rps} req/s to ${base} for ${minutes} min`);
const end = Date.now() + minutes * 60_000;
const timer = setInterval(() => { if (Date.now() < end) hit(nextPath()); }, 1000 / rps);
const report = setInterval(() => {
  console.log(`${new Date().toISOString()} requests=${stats.requests} 5xx=${stats.errors} slowest=${Math.round(stats.slowest)}ms`);
  stats = { requests: 0, errors: 0, slowest: 0 };
  if (Date.now() >= end) { clearInterval(timer); clearInterval(report); }
}, 60_000);
await hit('/api/courses');
