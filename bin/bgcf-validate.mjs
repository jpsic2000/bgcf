#!/usr/bin/env node
// npx bgcf-validate file.bgcf.json [...]
import { readFileSync } from 'node:fs';
import { validate } from '../src/validate.js';

const files = process.argv.slice(2).filter(a => a !== '--quiet');
const quiet = process.argv.includes('--quiet');
if (!files.length) {
  console.error('usage: bgcf-validate file.bgcf.json [...] [--quiet]');
  process.exit(2);
}

let bad = 0;
for (const f of files) {
  let doc;
  try { doc = JSON.parse(readFileSync(f, 'utf8')); }
  catch (e) { console.log(`${f}\n  ERROR  could not be parsed: ${e.message}\n`); bad++; continue; }

  const { errors, warnings, info } = validate(doc);
  const name = (doc.meta && doc.meta.name) || '(unnamed)';
  console.log(`${f}  ${name}`);
  for (const e of errors) console.log(`  ERROR  ${e}`);
  if (!quiet) for (const w of warnings) console.log(`  warn   ${w}`);
  if (info) {
    const parts = Object.entries(info.tally).sort().map(([k, v]) => `${k} x${v}`).join(', ') || 'none';
    console.log(`  ----   components: ${parts}`);
    console.log(`  ----   solid ${info.solid.toFixed(3)} m3` +
                (info.fill !== null ? ` (${(info.fill * 100).toFixed(0)}% of box)` : '') +
                `, mass ${info.mass.toFixed(1)} kg`);
  }
  if (!errors.length && (quiet || !warnings.length)) console.log('  OK');
  console.log();
  if (errors.length) bad++;
}
process.exit(bad ? 1 : 0);
