// Renders public/icons/icon.svg into the PNG sizes iOS and Android need. Uses Playwright's Chromium.
import fs from 'node:fs';
import { createRequire } from 'node:module';

// Works with a project or global Playwright install (set NODE_PATH for a global one).
const { chromium } = createRequire(import.meta.url)('playwright');

const svg = fs.readFileSync('public/icons/icon.svg', 'utf8');
// Maskable and Apple icons are full-bleed squares; the system rounds the corners.
const square = svg.replace(/rx="112"/, 'rx="0"');
const jobs = [
  ['icon-192.png', 192, svg],
  ['icon-512.png', 512, svg],
  // Maskable icons can be cropped to a circle: shrink the whole drawing into the middle 80%.
  ['icon-maskable-512.png', 512, square.replace(/(<rect[^>]*\/>)/, '$1<g transform="translate(51 51) scale(0.8)">').replace('</svg>', '</g></svg>')],
  ['apple-touch-icon.png', 180, square]
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size, src] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style><img src="data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}" width="${size}" height="${size}">`);
  await page.screenshot({ path: `public/icons/${name}`, omitBackground: true });
}
await browser.close();
console.log('Icons written to public/icons');
