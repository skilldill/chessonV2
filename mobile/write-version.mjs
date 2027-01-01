import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';

// Stamp the HTML and the update endpoint together, independently of the release label.
const dist = new URL('./dist/', import.meta.url);
// Keep the clock available offline without precaching the SPA or any API data.
const clockHTML = readFileSync(new URL('clock/index.html', dist), 'utf8');
const assets = Array.from(clockHTML.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g), m => m[1]);
if (!['.js', '.css'].every(ext => assets.some(path => path.endsWith(ext)))) {
  throw new Error('Missing clock assets');
}
const logo = readFileSync(new URL('chesson-logo.svg', dist));
assets.push('/chesson-logo.svg');
const worker = readFileSync(new URL('./clock-sw.js', import.meta.url), 'utf8');
const revision = createHash('sha256').update(worker).update(clockHTML).update(logo).digest('hex').slice(0, 24);
writeFileSync(new URL('clock-sw.js', dist),
  'const { revision, clockHTML, assets } = ' + JSON.stringify({ revision, clockHTML, assets }) + ';\n' + worker);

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
