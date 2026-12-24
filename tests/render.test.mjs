import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatRGB, heatInk } from '../assets/js/render.js';

const lum = (rgb) => {
  const [r, g, b] = rgb.map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test('numbers on every heat colour are readable (WCAG 4.5:1)', () => {
  for (let v = 0; v <= 1.0001; v += 0.01) {
    const bg = lum(heatRGB(v)), ink = heatInk(v) === '#fff' ? 1 : 0;
    const ratio = (Math.max(bg, ink) + 0.05) / (Math.min(bg, ink) + 0.05);
    assert.ok(ratio >= 4.5, `${v.toFixed(2)}: ${ratio.toFixed(2)}`);
  }
});
