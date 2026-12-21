#!/usr/bin/env node
// Stands in for the pager, chat, ticket and dead man's switch services in the playground: it accepts
// Alertmanager webhooks and prints one JSON line per alert, so you can see who would have been told what.
import { createServer } from 'node:http';

const PORT = Number(process.env.PORT ?? 9095);

createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const receiver = new URL(req.url, 'http://local').pathname.slice(1) || 'unknown';
  try {
    const payload = JSON.parse(body);
    for (const a of payload.alerts ?? []) {
      console.log(JSON.stringify({
        receiver, status: a.status, alertname: a.labels.alertname, severity: a.labels.severity,
        slo: a.labels.slo, env: a.labels.env, summary: a.annotations?.summary, runbook: a.annotations?.runbook_url,
      }));
    }
  } catch {
    console.log(JSON.stringify({ receiver, error: 'not an Alertmanager webhook', bytes: body.length }));
  }
  res.writeHead(200).end();
}).listen(PORT, () => console.log(JSON.stringify({ msg: 'sink listening', port: PORT })));
