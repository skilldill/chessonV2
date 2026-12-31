import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';

// Stamp the HTML and the update endpoint together, independently of the release label.
const dist = new URL('./dist/', import.meta.url);
const hash = createHash('sha256');
for (const name of readdirSync(dist, { recursive: true }).sort()) {
  if (name === 'version.json' || name.includes('.DS_Store')) continue;
  const file = new URL(name, dist);
  if (!statSync(file).isFile()) continue;
  hash.update(name).update(readFileSync(file));
}

const buildId = hash.digest('hex').slice(0, 24);
const index = new URL('index.html', dist);
const html = readFileSync(index, 'utf8');
if (!html.includes('</head>')) throw new Error('Missing HTML head');
writeFileSync(index, html.replace('</head>', `<meta name="chesson-build" content="${buildId}">\n  </head>`));
writeFileSync(new URL('version.json', dist), JSON.stringify({ buildId }));
