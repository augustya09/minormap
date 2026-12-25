import { describe, expect, it } from 'vitest';
import handbook from '../src/generated/handbook.json';
import { terms, batchLabel } from '../src/lib/community';

// Must match the rule in save_review, cloudflare/src/api.ts.
const TERM = /^20\d\d-\d\d (Sem 1|Sem 2|Summer)$/;

describe('review terms', () => {
  it('lists only semesters that have started, newest first, in the database format', () => {
    const t = terms(new Date(2026, 11, 21));
    expect(t[0]).toBe('2026-27 Sem 1');
    expect(t).not.toContain('2026-27 Sem 2');
    expect(t).toContain('2025-26 Summer');
    for (const x of t) expect(x).toMatch(TERM);
  });
  it('rolls over to the new academic year in August', () => {
    expect(terms(new Date(2027, 6, 31))[0]).toBe('2026-27 Summer');
    expect(terms(new Date(2027, 7, 1))[0]).toBe('2027-28 Sem 1');
  });
});

describe('batch labels', () => {
  it('shows degree and year, or nothing when hidden', () => {
    expect(batchLabel({ handle: 'a', role: 'member', batch: 2022, degree: 'f' } as any)).toMatch(/FD.*22/);
    expect(batchLabel({ handle: 'a', role: 'member', batch: null, degree: null } as any)).toBeFalsy();
  });
});

describe('handbook knowledge pack', () => {
  it('has every printed page once, in order, with text', () => {
    const pages = handbook.pages.map((p) => p.page);
    expect(pages).toEqual(Array.from({ length: pages.length }, (_, i) => i + 1));
    expect(pages.length).toBe(32);
    for (const p of handbook.pages) expect(p.text.trim().length).toBeGreaterThan(0);
  });
  it('keeps the transcribed course tables on the minor pages', () => {
    const ds = handbook.pages.find((p) => /Minor in Data Science/.test(p.text));
    expect(ds?.page).toBe(13);
    expect(ds?.text).toContain('CS F320');
    expect(ds?.text).toMatch(/transcribed by MinorMap/);
  });
});
