import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import { long, soft, widest } from '../src/lib/title';

const read = (f: string) => parse(readFileSync(new URL(`../src/content/${f}`, import.meta.url), 'utf8'));
const names = [...read('courses.yaml').map((c: { title: string }) => c.title), ...readdirSync(new URL('../src/content/minors', import.meta.url)).flatMap((f) => { const m = read(`minors/${f}`); return [m.name, ...m.careers.roles]; })];

test('every long word in a name can be divided, so none is cut in a narrow column', () => {
  const words = [...new Set(names.flatMap((n: string) => n.match(/[A-Za-z]{12,}/g) ?? []))];
  const cut = words.map((w) => soft(w).split('\u00ad')).filter((p) => p.some((x) => x.length > 11 || x.length < 3));
  expect(words.length).toBeGreaterThan(40);
  expect(cut).toEqual([]);
  expect(soft('Nanoscience and Nanobiotechnology').replaceAll('\u00ad', '-')).toBe('Nano-science and Nano-bio-technology');
});
test('a title is measured by its widest word, by how wide its letters are and not by how many it has', () => {
  expect(widest('Object Oriented Programming') / 6.95).toBeCloseTo(1.03, 1); // 6.95 in a browser, and the room for rounding
  expect(widest('Willow')).toBeGreaterThan(widest('illicitly')); // six letters against nine
  for (const [name, ems] of [['Semiconductor Devices and Technology', 20.53], ['Philosophy, Economics and Politics', 18.02], ['Physics', 3.91]] as const) expect(Math.abs(long(name) / ems - 1), name).toBeLessThan(0.02);
});
