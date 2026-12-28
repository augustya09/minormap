/** What a student comes to the tools with. */
export const TOOL_GROUPS = ['Which minor?', 'When to take it', "How it's going"];
// The tools, listed once so their own page and the search agree. (k is the picture, g the group.)
export const TOOLS = [
  { u: '/plan/match/', k: 'match', g: 0, t: 'Matchmaker', s: 'Eight short questions, and the three minors that suit you best.', x: 'quiz recommend find which minor should i take interests career suggest' },
  { u: '/plan/fit/', k: 'fit', g: 0, t: 'Eligibility checker', s: 'Which minors are open to you, and what each adds to your degree.', x: 'fit eligible overlap cdc extra courses cost' },
  { u: '/plan/compare/', k: 'compare', g: 0, t: 'Compare minors', s: 'Two or three side by side, or all of them in one table.', x: 'versus vs difference side by side comparison table list all filter area' },
  { u: '/plan/roadmap/', k: 'roadmap', g: 1, t: 'Semester planner', s: 'A minor laid out over your semesters, around PS-2.', x: 'roadmap timeline schedule semester plan ps2 drag' },
  { u: '/plan/track/', k: 'track', g: 1, t: 'Progress tracker', s: "What you've done, what's left, and a line for your CV.", x: 'progress done remaining resume linkedin sop' },
  { u: '/tools/gpa/', k: 'gpa', g: 2, t: 'GPA calculator', s: "Your minor's GPA against the 4.5 minimum, and your CGPA.", x: 'grade cgpa target sgpa' },
  { u: '/tools/pyq/', k: 'pyq', g: 2, t: 'Past-paper analyser', s: 'Add old question papers and see which topics keep coming up.', x: 'pyq previous year question papers pdf library frequency topics exam' },
];

/** Words a student might search for that a rule's own title doesn't have. */
export const RULE_WORDS: Record<string, string> = {
  structure: 'basics overview how what is a minor size core electives',
  overlap: 'cdc gir compulsory share both',
  electives: 'opel huel del open humanities disciplinary',
  extra: 'additional more than degree four',
  'no-double': 'dual degree double count',
  one: 'two minors second how many',
  project: 'sop lop dop',
  gpa: 'grade cgpa minimum',
  cutoffs: 'cgpa cutoff minimum eligibility',
  declare: 'register apply date when deadline process',
  fee: 'cost money price charge payment',
  priority: 'registration prs',
  certificate: 'transcript proof',
  'any-degree': 'branch major combination',
  'how-graded': 'grading curve relative average marks cutoff',
  letters: 'grade points a b c d e scale',
  handout: 'evaluation weightage scheme marks',
  components: 'midsem compre quiz evaluation open book',
  scripts: 'answer sheets recheck average highest',
  repeating: 'improvement again retake',
  nc: 'fail failed not cleared backlog',
  unfinished: 'drop leave quit incomplete',
  overstay: 'extra semester stay longer',
  'practice-school': 'ps1 ps2 thesis alongside',
  'higher-degree': 'g course me mtech fifth level',
  prerequisites: 'prereq before needs',
  'not-running': 'closed offered low enrolment',
  'dual-degree': 'thesis fifth year',
};
