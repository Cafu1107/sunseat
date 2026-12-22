import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DICT } from '../assets/js/i18n.js';

const placeholders = (v) => JSON.stringify(v).match(/\{\w+\}/g)?.sort() ?? [];

test('Turkish and English have the same keys', () => {
  const tr = Object.keys(DICT.tr), en = Object.keys(DICT.en);
  assert.deepEqual(tr.filter((k) => !(k in DICT.en)), [], 'missing in English');
  assert.deepEqual(en.filter((k) => !(k in DICT.tr)), [], 'missing in Turkish');
});

test('the same {placeholders} in both languages', () => {
  for (const k of Object.keys(DICT.tr)) {
    assert.deepEqual(placeholders(DICT.en[k]), placeholders(DICT.tr[k]), k);
  }
});

test('no empty strings', () => {
  for (const lang of ['tr', 'en']) {
    for (const [k, v] of Object.entries(DICT[lang])) {
      if (typeof v === 'string') assert.ok(v.trim(), `${lang}.${k}`);
    }
  }
});

test('every data-i18n key used in index.html exists', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const used = [...html.matchAll(/data-i18n(?:-ph|-aria)?="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length > 10);
  assert.deepEqual(used.filter((k) => !(k in DICT.tr)), []);
});
