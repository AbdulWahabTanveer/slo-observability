// Smoke test for the playground simulator: a fault switched on over HTTP shows up in its metrics
// with the same names and labels the SLO rules select on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = 19300 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${PORT}`;
const sim = fileURLToPath(new URL('../tools/burn/simulator.mjs', import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitUp() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`${base}/faults`)).ok) return; } catch { /* not listening yet */ }
    await sleep(100);
  }
  throw new Error('simulator did not start');
}

test('simulator exports the course platform series and honours faults', async (t) => {
  const child = spawn(process.execPath, [sim], { env: { ...process.env, PORT: String(PORT), RPS: '40', ENVS: 'prod,dev' }, stdio: 'ignore' });
  t.after(() => child.kill());
  await waitUp();

  const set = await fetch(`${base}/faults/prod`, { method: 'PUT', body: JSON.stringify({ api: { errorRate: 1 }, minutes: 1 }) });
  assert.equal(set.status, 200);
  await sleep(2500);
  const metrics = await (await fetch(`${base}/metrics`)).text();

  assert.match(metrics, /^http_request_duration_seconds_count\{app="course-api",env="prod",route="[a-z]+",method="(GET|POST)",status="500"\} \d+$/m);
  assert.match(metrics, /^http_request_duration_seconds_bucket\{app="course-api",env="dev",[^}]*,le="0\.5"\} \d+$/m);
  assert.doesNotMatch(metrics, /env="dev"[^}]*status="500"/, 'a prod fault must not leak into dev');
  // An API fault fails the pages that call it, at the ingress.
  assert.match(metrics, /^traefik_service_requests_total\{code="502",method="GET",protocol="http",service="course-prod-course-course-platform-web-http@kubernetes"\} \d+$/m);

  assert.equal((await fetch(`${base}/faults`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${base}/faults/staging`, { method: 'PUT', body: '{}' })).status, 404);
});
