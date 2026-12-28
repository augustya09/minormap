// The covers. Each figure is worked out from its subject's own maths, so it's a real drawing of something, and one
// thing in it can be changed.
import type { Figure, Inks } from './kit.ts';
import { BOOKS } from './books.ts';

/** Every book's colours. The rules are a book too, in plain grey, and on no shelf. */
export const INKS: Record<string, Inks> = { ...Object.fromEntries(Object.entries(BOOKS).map(([id, b]) => [id, b.inks])), rules: { cloth: '#41484d', paper: '#f5ecd8', deep: '#6b7479', spot: '#f0a63a' } };

const files = import.meta.glob<{ default: Figure }>(['./*.ts', '!./kit.ts', '!./books.ts', '!./index.ts'], { eager: true });
export const FIGURES: Record<string, Figure> = Object.fromEntries(Object.keys(INKS).map((id) => {
  const f = files[`./${id}.ts`];
  if (!f) throw new Error(`${id} has a book, but src/figures/${id}.ts doesn't exist`);
  return [id, f.default];
}));

/** A book's colours, for the style of whatever is bound in them. */
export const inks = (id: string) => { const { cloth, paper, deep, spot } = INKS[id]; return `--cloth:${cloth};--paper:${paper};--deep:${deep};--spot:${spot}`; };
/** Where a figure's slider stands for the i-th of n drawings, spread evenly over what it can do. */
export const setting = (id: string, i: number, n: number) => {
  const { min, max, step } = FIGURES[id].knob;
  return Math.min(max, min + Math.round(((n > 1 ? i / (n - 1) : 0.5) * (max - min)) / step) * step);
};
export { BOOKS };
