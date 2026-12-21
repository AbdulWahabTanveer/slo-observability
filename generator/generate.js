#!/usr/bin/env node
// npm run generate          write every generated file
// npm run generate -- --check  exit 1 if any generated file differs from what the spec produces
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSpec, SpecError } from './spec.js';
import { outputs } from './outputs.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

try {
  const spec = loadSpec(join(root, 'slo/course-platform.yaml'), { runbookDir: join(root, 'docs/runbooks') });
  const drifted = [];
  for (const [rel, content] of Object.entries(outputs(spec))) {
    const file = join(root, rel);
    const current = existsSync(file) ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : null;
    if (current === content) continue;
    if (check) { drifted.push(rel); continue; }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    console.log(`wrote ${rel}`);
  }
  if (check && drifted.length) {
    console.error(`Generated files are out of date with the spec: ${drifted.join(', ')}\nRun \`npm run generate\` and commit the result.`);
    process.exit(1);
  }
  if (check) console.log('generated files match the spec');
} catch (err) {
  if (err instanceof SpecError) {
    console.error(`slo/course-platform.yaml: ${err.message}`);
    process.exit(2);
  }
  throw err;
}
