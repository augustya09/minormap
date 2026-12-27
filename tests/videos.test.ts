import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { forCourse, pageOf, playerOf, type Video } from '../src/lib/videos';

const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const videos = parse(read('content/videos.yaml')) as (Video & { for: (string | Record<string, string>)[] })[];
const codes = (parse(read('content/courses.yaml')) as { code: string }[]).map((c) => c.code);
const uses = videos.flatMap((v) => v.for.map((x) => ({ v, code: forCourse(x)[0], note: forCourse(x)[1] })));

describe('recommended videos', () => {
  it('give every course one to four', () => {
    const n = (c: string) => uses.filter((u) => u.code === c).length;
    expect(codes.filter((c) => n(c) < 1 || n(c) > 4)).toEqual([]);
    expect(uses.filter((u) => !codes.includes(u.code)).map((u) => u.code)).toEqual([]);
  });
  it('are each listed once, and name a course once', () => {
    const ids = videos.map((v) => v.list ?? v.video);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    const pairs = uses.map((u) => `${u.code} ${u.v.title}, ${u.v.list ?? u.v.video}`);
    expect(pairs.filter((x, i) => pairs.indexOf(x) !== i)).toEqual([]);
  });
  it('say what they are and whose', () => {
    expect(videos.filter((v) => [v.title, v.by].some((x) => typeof x !== 'string' || x.length < 3 || x !== x.trim())).map((v) => v.title)).toEqual([]);
    expect(uses.filter((u) => u.note?.match(/\.$|^\s|\s$/)).map((u) => u.note)).toEqual([]);
  });
  it('use only characters the site has letters for', () => {
    const drawn = [...read('styles/tokens.css').matchAll(/unicode-range:\s*([^;]+);/g)].flatMap((m) => m[1].split(',').map((r) => r.trim().replace(/^U\+/i, '').split('-').map((h) => parseInt(h, 16))));
    const has = (ch: string) => drawn.some(([a, b = a]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b);
    expect([...new Set(uses.flatMap((u) => [...u.v.title, ...u.v.by, ...(u.note ?? '')]))].filter((ch) => !has(ch))).toEqual([]);
  });
  it('point at the right page and player', () => {
    const list = { list: 'PLabc', title: '', by: '' }, one = { video: 'abc', title: '', by: '' };
    expect([pageOf(list), pageOf(one)]).toEqual(['https://www.youtube.com/playlist?list=PLabc', 'https://www.youtube.com/watch?v=abc']);
    expect([playerOf(list), playerOf(one)].map((u) => u.split('autoplay')[0])).toEqual(['https://www.youtube-nocookie.com/embed/videoseries?list=PLabc&', 'https://www.youtube-nocookie.com/embed/abc?']);
  });
});
