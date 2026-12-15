// Text must be readable in light and dark mode: contrast of at least 4.5 to 1 (WCAG AA).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const block = (start) => Object.fromEntries([...css.slice(css.indexOf(start)).split('}')[0].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
const shared = Object.fromEntries([...css.matchAll(/--(fill|fill-red|warm):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
const modes = { dark: { ...shared, ...block(':root {') }, light: { ...shared, ...block(":root[data-theme='light'] {") } };

const rgb = (hex) => { const h = hex.slice(1); return (h.length === 3 ? [...h].map((c) => c + c) : h.match(/../g)).map((x) => parseInt(x, 16)); };
const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (over, under, part) => over.map((v, i) => v * part + under[i] * (1 - part));

for (const [mode, v] of Object.entries(modes)) {
  test(`${mode} mode text is readable`, () => {
    const c = (n) => rgb(n.startsWith('#') ? n : v[n]);
    const check = (text, back, name) => assert.ok(ratio(c(text), back) >= 4.5, `${name}: ${ratio(c(text), back).toFixed(2)}`);
    for (const text of ['text', 'muted', 'blue', 'red']) for (const back of ['bg', 'card', 'card-2']) check(text, c(back), `${text} on ${back}`);
    for (const text of ['text', 'muted']) for (const back of ['tile', 'side']) check(text, c(back), `${text} on ${back}`);
    for (const text of ['green', 'orange']) check(text, c('card'), `${text} on card`);
    for (const text of ['well-text', 'yellow', 'red', 'muted']) check(text, c('well'), `${text} on well`);
    // Coloured labels on a wash of their own colour.
    for (const text of ['blue', 'green', 'orange', 'yellow']) for (const back of ['bg', 'card']) check(text, mix(c(text), c(back), parseInt(v.tint) / 100), `${text} on its tint over ${back}`);
    for (const back of ['fill', 'fill-red', 'warm']) check('#ffffff', c(back), `white on ${back}`);
    check('#3c3c43', c('tile-on'), 'status on a lit tile');
    check('inverse-text', c('inverse'), 'chosen button');
    check('text', c('segment'), 'chosen segment');
    // Plugin names in the logs, for every hue.
    const hsl = (h, [l, sat]) => [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return 255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); });
    const tag = (n) => v[n].match(/\d+/g).map((x) => x / 100).reverse();
    for (let h = 0; h < 360; h += 10) { const r = ratio(hsl(h, tag('tag-text')), hsl(h, tag('tag-back'))); assert.ok(r >= 4.5, `log name, hue ${h}: ${r.toFixed(2)}`); }
    assert.ok(ratio(c('chart'), c('card')) >= 3, 'chart line');
  });
}
