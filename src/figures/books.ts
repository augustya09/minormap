// The books, in the order they stand on the shelf, and the section each stands in. Every name is stamped in a colour with at least
// 4.5 to 1 against its cloth.
import type { Inks } from './kit.ts';
export type Book = { at: string; inks: Inks };
export const BOOKS: Record<string, Book> = {
  'materials-science': { at: 'Engineering', inks: { cloth: '#3a4860', paper: '#f5ecd8', deep: '#232e42', spot: '#f77c56' } },
  'aeronautics': { at: 'Engineering', inks: { cloth: '#2a5b9a', paper: '#f5ecd8', deep: '#1a3f73', spot: '#f4b93c' } },
  'computational-mechanics': { at: 'Engineering', inks: { cloth: '#202c5b', paper: '#f5ecd8', deep: '#3e5387', spot: '#f77c56' } },
  'robotics-and-automation': { at: 'Engineering', inks: { cloth: '#11597e', paper: '#f5ecd8', deep: '#397ca2', spot: '#f77c56' } },
  'semiconductor-devices': { at: 'Engineering', inks: { cloth: '#afd1ea', paper: '#152855', deep: '#5a8bb7', spot: '#cc361e' } },
  'physics': { at: 'Science and health', inks: { cloth: '#312d79', paper: '#f5ecd8', deep: '#1f1c55', spot: '#f77c56' } },
  'water-and-sanitation': { at: 'Science and health', inks: { cloth: '#057490', paper: '#f5ecd8', deep: '#004a60', spot: '#f4b93c' } },
  'quantum-information': { at: 'Science and health', inks: { cloth: '#003442', paper: '#f5ecd8', deep: '#1b6f80', spot: '#f4b93c' } },
  'nanoscience': { at: 'Science and health', inks: { cloth: '#a9ddd6', paper: '#013333', deep: '#57a19b', spot: '#cc361e' } },
  'biomedical-engineering': { at: 'Science and health', inks: { cloth: '#026565', paper: '#f5ecd8', deep: '#003e3f', spot: '#f77c56' } },
  'tissue-engineering': { at: 'Science and health', inks: { cloth: '#08745d', paper: '#f5ecd8', deep: '#034e3f', spot: '#f0ce65' } },
  'finance': { at: 'Business', inks: { cloth: '#0a4532', paper: '#f5ecd8', deep: '#25664b', spot: '#f4b93c' } },
  'entrepreneurship': { at: 'Business', inks: { cloth: '#26753e', paper: '#f5ecd8', deep: '#0a4a23', spot: '#f4b93c' } },
  'management': { at: 'Business', inks: { cloth: '#2f5227', paper: '#f5ecd8', deep: '#4f7540', spot: '#f4b93c' } },
  'supply-chain-analytics': { at: 'Business', inks: { cloth: '#54792b', paper: '#fdfaef', deep: '#34521a', spot: '#f4b93c' } },
  'computational-economics': { at: 'Computing', inks: { cloth: '#545a21', paper: '#f5ecd8', deep: '#3a3e0f', spot: '#f4b93c' } },
  'data-science': { at: 'Computing', inks: { cloth: '#eeb737', paper: '#2b1b0d', deep: '#c06f0a', spot: '#be241b' } },
  'data-science-climate-health': { at: 'Computing', inks: { cloth: '#ecddb9', paper: '#51240e', deep: '#d7a76c', spot: '#d33f1d' } },
  'computing-and-intelligence': { at: 'Computing', inks: { cloth: '#ef7926', paper: '#2b1b0d', deep: '#c1560e', spot: '#fefaef' } },
  'film-and-media': { at: 'Humanities', inks: { cloth: '#bf2d1f', paper: '#f5ecd8', deep: '#721310', spot: '#f4b93c' } },
  'english-studies': { at: 'Humanities', inks: { cloth: '#811c2b', paper: '#f5ecd8', deep: '#570d19', spot: '#f7b7bf' } },
  'public-policy': { at: 'Humanities', inks: { cloth: '#942e60', paper: '#f5ecd8', deep: '#5d1539', spot: '#f4b93c' } },
  'pep': { at: 'Humanities', inks: { cloth: '#56275d', paper: '#f5ecd8', deep: '#995398', spot: '#f77c56' } },
};
