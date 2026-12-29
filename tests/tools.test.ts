import { describe, it, expect } from 'vitest';
import { analyse, stripHeaders } from '../src/lib/pyq';
import { autoPlan, semesters } from '../src/lib/planner';
import { securityHeaders } from '../integrations/minormap.mjs';

describe('past papers', () => {
  it('ignores the lines printed on every paper', () => {
    const s = stripHeaders('BIRLA INSTITUTE OF TECHNOLOGY AND SCIENCE, PILANI\nSecond Semester 2023-24\nMax. Marks: 80\nQ1. Explain gradient descent.');
    expect(s).toBe('Q1. Explain gradient descent.');
  });
  it('keeps a question that happens to use a header word', () => {
    expect(stripHeaders('Q3. Find the duration of the pulse.')).toMatch(/pulse/);
    expect(stripHeaders('2) Instructions to the processor are pipelined. Explain.')).toMatch(/pipelined/);
  });
  it('ranks a phrase by how many papers mention it', () => {
    const terms = analyse(['Q1. Explain gradient descent.', 'Q2. Derive gradient descent for softmax softmax.', 'Q1. Use gradient descent.']);
    expect(terms[0]).toMatchObject({ t: 'gradient descent', d: 3 });
    expect(terms.some((t: { t: string }) => t.t === 'gradient')).toBe(false);
  });
  it('joins words split across lines', () => {
    expect(analyse(['Q1. Explain regres-\nsion.', 'Q1. Use regression.'])[0].t).toBe('regression');
  });
});

describe('planner order', () => {
  const sems = semesters({ years: 4, ps2: '4-1', from: '2-1', summers: false });
  const at = (plan: Record<string, string | null>, code: string) => sems.findIndex((s) => s.id === plan[code]);
  it('places core courses before electives', () => {
    const plan = autoPlan([{ code: 'BITS F453', u: 3 }, { code: 'BITS F464', u: 3, core: true }, { code: 'CS F320', u: 3, core: true }], sems, 3);
    expect(at(plan, 'BITS F464')).toBeLessThan(at(plan, 'BITS F453'));
    expect(at(plan, 'CS F320')).toBeLessThan(at(plan, 'BITS F453'));
  });
  it('still puts a prerequisite first, even when it is an elective', () => {
    const plan = autoPlan([{ code: 'AA F300', u: 3, core: true, requires: [{ any: ['BB F200'], say: 'The BB course' }] }, { code: 'BB F200', u: 3 }], sems, 6);
    expect(at(plan, 'BB F200')).toBeLessThan(at(plan, 'AA F300'));
  });
});

describe('security headers', () => {
  const h = securityHeaders(["'sha256-abc'"]);
  it('allows only our own scripts', () => {
    const script = h['content-security-policy'].split('; ').find((d: string) => d.startsWith('script-src'));
    expect(script).toBe("script-src 'self' 'sha256-abc' 'wasm-unsafe-eval'");
  });
  it("lets in YouTube's player, Google Drive's viewer and no other frame", () => {
    expect(h['content-security-policy'].split('; ').filter((d: string) => /^(frame|child|default)-src/.test(d))).toEqual(["default-src 'self'", 'frame-src https://www.youtube-nocookie.com https://drive.google.com https://docs.google.com https://accounts.google.com']);
  });
  it('stops other sites from framing this one', () => {
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['x-frame-options']).toBe('DENY');
  });
});
