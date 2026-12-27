// The tools, listed once so their own page and the search agree.
export const TOOLS = [
  { u: '/plan/match/', t: 'Matchmaker', s: 'Which minors suit your interests, strengths and plans, with reasons.', x: 'quiz recommend find which minor should i take interests career suggest' },
  { u: '/plan/fit/', t: 'Eligibility checker', s: 'Which minors are open to you, and what each adds to the courses your degree already has.', x: 'fit eligible overlap cdc extra courses cost' },
  { u: '/plan/compare/', t: 'Compare minors', s: 'Up to three side by side: size, core courses, what is running and what they share.', x: 'versus vs difference side by side comparison' },
  { u: '/plan/roadmap/', t: 'Semester planner', s: "A minor laid out over your semesters, around PS-2 and each course's own semester.", x: 'roadmap timeline schedule semester plan ps2 drag' },
  { u: '/plan/track/', t: 'Progress tracker', s: "What you've done, what is left, and a line for your CV.", x: 'progress done remaining resume linkedin sop' },
  { u: '/tools/gpa/', t: 'GPA calculator', s: "Your minor's GPA against the 4.5 minimum, what you need from here, and your CGPA.", x: 'grade cgpa target sgpa' },
  { u: '/tools/pyq/', t: 'Past-paper analyser', s: 'Add old question papers and see which topics keep coming up.', x: 'pyq previous year question papers pdf library frequency topics exam' },
];

/** Words a student might search for that a rule's own title doesn't have. */
export const RULE_WORDS: Record<string, string> = {
  structure: 'basics overview how what is a minor size core electives',
  overlap: 'cdc gir compulsory share both',
  'no-double': 'two minors double count',
  project: 'sop lop dop',
  gpa: 'grade cgpa minimum',
  cutoffs: 'cgpa cutoff minimum eligibility',
  declare: 'register apply date when deadline process',
  fee: 'cost money price charge payment',
  priority: 'registration prs',
  certificate: 'transcript proof',
  'any-degree': 'branch major combination',
  'open-electives': 'opel',
  prerequisites: 'prereq before needs',
  'not-running': 'closed offered low enrolment',
  'dual-degree': 'thesis fifth year',
};
