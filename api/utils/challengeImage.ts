import { readFileSync } from 'node:fs';
import { renderAsync } from '@resvg/resvg-js';
import { previewCopy, type PreviewLanguage, type PreviewResult } from './challengePreview';

const asset = (file: string) => readFileSync(new URL('../assets/challenge/' + file, import.meta.url)).toString('base64');
const logo = asset('chesson-logo.svg');
const light = asset('knight-white.png');
const dark = asset('knight-black.png');
const fontFiles = [require.resolve('@expo-google-fonts/manrope/800ExtraBold/Manrope_800ExtraBold.ttf')];

// Project the tiles onto a receding board beneath the two knights.
function board() {
  const point = (column: number, row: number) => {
    const scale = 1 / (1 - row * 0.085);
    return `${902 + (column - 4) * 67 * scale},${419 + (scale - 1) * 139}`;
  };
  let tiles = '';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const corners = [point(c, r), point(c + 1, r), point(c + 1, r + 1), point(c, r + 1)];
      tiles += `<polygon points="${corners.join(' ')}" fill="${(c + r) % 2 ? '#0d0e25' : '#9d9bff'}"/>`;
    }
  }
  return tiles;
}

const sparkles = [[682,143,10],[756,72,5],[892,206,9],[1136,120,6],[1104,54,10],[621,335,5],[925,107,4],[1145,395,9]]
  .map(([x,y,r]) => `<path transform="translate(${x} ${y}) scale(${r})" d="M0 -1.5 Q.12 -.1 1 0 Q.12 .1 0 1.5 Q-.12 .1 -1 0 Q-.12 -.1 0 -1.5" fill="#ecf1ff"/>`).join('');

const scenery = `<defs>
  <linearGradient id="sky" x2="1" y2=".6">
    <stop stop-color="#15132d"/><stop offset="1" stop-color="#08091b"/>
  </linearGradient>
  <radialGradient id="violet">
    <stop stop-color="#bcadff"/><stop offset=".46" stop-color="#7554ed" stop-opacity=".85"/>
    <stop offset="1" stop-color="#533ee4" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="mist">
    <stop stop-color="#49ffdc" stop-opacity=".64"/><stop offset="1" stop-color="#2aa9ae" stop-opacity="0"/>
  </radialGradient>
  <linearGradient id="fade" x2="0" y2="1">
    <stop stop-color="#08091b" stop-opacity="0"/><stop offset="1" stop-color="#08091b" stop-opacity=".95"/>
  </linearGradient>
</defs>
<rect width="1200" height="630" fill="url(#sky)"/>
<ellipse cx="900" cy="320" rx="540" ry="490" fill="url(#violet)"/>
<ellipse cx="1110" cy="274" rx="335" ry="360" fill="url(#mist)"/>
<ellipse cx="50" cy="690" rx="530" ry="300" fill="url(#violet)" opacity=".21"/>
<g fill="none" stroke="#dedaff" opacity=".23">
  <circle cx="914" cy="333" r="252"/><circle cx="914" cy="333" r="270" stroke-dasharray="2 12" stroke-width="3"/>
</g>
${sparkles}
<g opacity=".43">${board()}</g>
<rect y="419" width="1200" height="211" fill="url(#fade)"/>
<ellipse cx="1020" cy="451" rx="136" ry="22" fill="#03041a" opacity=".7"/>
<image href="data:image/png;base64,${dark}" x="878" y="95" width="284" height="385"/>
<ellipse cx="781" cy="496" rx="153" ry="26" fill="#03041a" opacity=".7"/>
<image href="data:image/png;base64,${light}" x="614" y="163" width="320" height="369"/>
<image href="data:image/svg+xml;base64,${logo}" x="72" y="60" width="211" height="44"/>`;

async function render(result: PreviewResult, language: PreviewLanguage) {
  const copy = previewCopy(result, language);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    ${scenery}
    <g font-family="Manrope" font-weight="800" fill="#fff">
      <text x="74" y="206" fill="#c1b6ff" font-size="26" letter-spacing="3">${copy.label}</text>
      <text x="63" y="346" font-size="${result.score === 100 ? 122 : 154}" letter-spacing="-6">${result.score}<tspan dx="22" font-size="${language === 'en' ? 63 : 76}" letter-spacing="-3">${copy.unit}</tspan></text>
      <g transform="translate(97 419)" stroke="#77f6d5" stroke-width="5" stroke-linecap="round" fill="none">
        <circle r="21"/><path d="M0 -21 V-28 M-6 -28 H6 M0 -10 V0 L8 5 M15 -16 L19 -20"/>
      </g>
      <text x="138" y="434" font-size="47" fill="#77f6d5">${copy.timer}</text>
      <text x="72" y="552" font-size="${result.score === 100 ? 45 : 53}" letter-spacing="-1.7">${copy.question}</text>
    </g>
  </svg>`;
  const image = await renderAsync(svg, { font: { fontFiles, loadSystemFonts: false, defaultFontFamily: 'Manrope' } });
  return image.asPng();
}

// Scores with identical settings share a PNG. Never cache ids, receipts or puzzle data.
const images = new Map<string, Promise<Buffer>>();
export function challengeImage(result: PreviewResult, language: PreviewLanguage) {
  const key = [language, result.score, result.seconds, result.increment].join(':');
  const existing = images.get(key);
  if (existing) return existing;
  if (images.size >= 32) images.delete(images.keys().next().value!);
  const pending = render(result, language).catch(error => {
    images.delete(key);
    throw error;
  });
  images.set(key, pending);
  return pending;
}
