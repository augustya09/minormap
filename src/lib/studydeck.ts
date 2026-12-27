// What StudyDeck, the Students' Union Technical Team's study portal, has for each course. The counts are in
// src/content/studydeck.yaml. The files stay on StudyDeck, behind its sign-in, and this site only points to them.
export const STUDYDECK = { url: 'https://studydeck.bits-sutechteam.org/resources', checked: '27 Dec 2026' };

/** The kinds of file, in the order students ask for them. */
export const KINDS = [
  { id: 'papers', name: 'Past papers', what: 'Midsems, compres, quizzes and tests, some with solutions' },
  { id: 'slides', name: 'Slides', what: 'Lecture slides and other lecture material' },
  { id: 'notes', name: 'Notes', what: 'Class notes, typed or handwritten' },
  { id: 'tutorials', name: 'Tutorials', what: 'Tutorial sheets, assignments and practice problems' },
  { id: 'labs', name: 'Labs', what: 'Lab sheets and code' },
  { id: 'recordings', name: 'Recordings', what: 'Lecture videos' },
  { id: 'other', name: 'Other files', what: 'Everything else, links included' },
] as const;
type Kind = (typeof KINDS)[number]['id'];
export type Study = Partial<Record<Kind, number>> & { handouts: string[] };

/** The kinds worth a trip to StudyDeck. A handout on its own, or a stray file, isn't. */
export const MATERIAL = KINDS.filter((k) => k.id !== 'other');
export const hasMaterial = (s?: Study) => !!s && MATERIAL.some((k) => s[k.id]);
