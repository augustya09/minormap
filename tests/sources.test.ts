import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CITE, cite } from '../src/lib/sources';

const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const minors = readdirSync(new URL('../src/content/minors', import.meta.url)).map((f) => parse(read(`content/minors/${f}`)));

describe('the page a fact is on', () => {
  it('is named in words, and opens in the PDF', () => {
    expect(cite('bulletin IV-129')).toMatchObject({ text: 'Bulletin, page IV-129', url: expect.stringMatching(/^https:\/\/www\.bits-pilani\.ac\.in\/.*\.pdf#page=337$/) });
    expect(cite('bulletin VI-1').url).toMatch(/#page=610$/);
    expect(cite('regs 43').url).toMatch(/^https:\/\/academic\.bits-pilani\.ac\.in\/.*#page=46$/);
    expect(cite('handbook 8')).toMatchObject({ text: 'Minors handbook, page 8', url: undefined });
    for (const bad of ['bulletin 129', 'regs', 'handbook IV-1', 'page 4']) expect(() => cite(bad)).toThrow();
  });
  it('is given for every rule, minor and prerequisite', () => {
    const all = [...parse(read('content/rules.yaml')).flatMap((r: any) => r.cite), ...parse(read('content/prerequisites.yaml')).map((p: any) => p.cite), ...minors.flatMap((m) => [m.cite, ...(m.notes ?? []), ...(m.restrictions ?? [])].map((x: any) => x.cite ?? x))];
    expect(all.length).toBeGreaterThan(70);
    expect(all.filter((c) => !CITE.test(c))).toEqual([]);
  });
});
describe('a minor that needs some electives from each group', () => {
  it('names groups that its electives are really in, with enough in each', () => {
    const asks = minors.filter((m) => m.atLeast);
    expect(asks.map((m) => m.name)).toEqual(['Biomedical Engineering']);
    for (const m of asks) for (const [pool, n] of Object.entries(m.atLeast)) expect(m.electives.filter((s: any) => s.pool === pool).length).toBeGreaterThanOrEqual(n as number);
  });
});
