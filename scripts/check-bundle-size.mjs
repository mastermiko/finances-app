#!/usr/bin/env node
/**
 * Size of the initial JavaScript. Not a limit: it only matters on the very first
 * visit (the service worker then serves everything from the device), and what counts
 * is the time to the first screen, checked by Lighthouse. A sudden rise is reported.
 * Follows the static import graph from the entry script of dist/index.html
 * (what the browser must download before the first screen) and sums gzip sizes.
 * Lazy chunks (other screens, charts, worker, schemas, en catalogue) are excluded.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** About 10 % above the current size: adjust it when a rise is intended. */
const ALERT = 225 * 1000;
const dist = 'dist';
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = /<script type="module"[^>]*src="\.\/(assets\/[^"]+\.js)"/.exec(html)?.[1];
if (!entry) throw new Error('Entry script not found in dist/index.html');

const seen = new Set([entry]);
const queue = [entry];
while (queue.length > 0) {
  const file = queue.pop();
  const code = readFileSync(join(dist, file), 'utf8');
  for (const [, dep] of code.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) {
    const path = `assets/${dep}`;
    if (!seen.has(path)) {
      seen.add(path);
      queue.push(path);
    }
  }
}

const rows = [...seen]
  .map((file) => ({ file, gzip: gzipSync(readFileSync(join(dist, file)), { level: 9 }).length }))
  .sort((a, b) => b.gzip - a.gzip);
const total = rows.reduce((sum, r) => sum + r.gzip, 0);
const kb = (n) => `${(n / 1000).toFixed(1)} kB`;
for (const r of rows.slice(0, 8)) console.log(`${kb(r.gzip).padStart(9)}  ${r.file}`);
console.log(
  `${rows.length} chunks — initial JavaScript: ${kb(total)} gzip (alert above ${kb(ALERT)})`,
);
if (total > ALERT) {
  const message = `Initial JavaScript rose to ${kb(total)} gzip (alert above ${kb(ALERT)}).`;
  console.warn(process.env.GITHUB_ACTIONS ? `::warning title=Bundle size::${message}` : message);
}
