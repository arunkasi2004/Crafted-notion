import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MAX_FIRST_ROUTE_GZIP_BYTES = 200 * 1024; // 200 KB gzipped budget
const distDir = path.resolve(process.cwd(), 'dist');
const htmlPath = path.join(distDir, 'index.html');

if (!fs.existsSync(htmlPath)) {
  console.error('dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');
const assetMatches = [
  ...html.matchAll(/<script[^>]+src="([^"]+)"/g),
  ...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g),
];

const seen = new Set();
let totalRaw = 0;
let totalGzip = 0;

console.log('Initial entry & preloaded JS assets:');
for (const match of assetMatches) {
  const rel = match[1].replace(/^\//, '');
  if (!rel.endsWith('.js') || seen.has(rel)) continue;
  seen.add(rel);
  const fullPath = path.join(distDir, rel);
  if (!fs.existsSync(fullPath)) continue;
  const buf = fs.readFileSync(fullPath);
  const gzipSize = zlib.gzipSync(buf, { level: 9 }).length;
  totalRaw += buf.length;
  totalGzip += gzipSize;
  console.log(
    `  - ${rel.padEnd(44)} raw ${(buf.length / 1024).toFixed(2)} KB | gzip ${(gzipSize / 1024).toFixed(2)} KB`
  );
}

console.log(
  `\nTotal first-route JS: ${(totalRaw / 1024).toFixed(2)} KB raw | ${(totalGzip / 1024).toFixed(2)} KB gzip (budget: ${(MAX_FIRST_ROUTE_GZIP_BYTES / 1024).toFixed(0)} KB gzip)`
);

if (totalGzip > MAX_FIRST_ROUTE_GZIP_BYTES) {
  console.error(
    `\nFAIL: First-route JS gzipped size (${(totalGzip / 1024).toFixed(2)} KB) exceeds ${(MAX_FIRST_ROUTE_GZIP_BYTES / 1024).toFixed(0)} KB budget!`
  );
  process.exit(1);
}

console.log('PASS: First-route JS is within the 200 KB gzipped budget.');
