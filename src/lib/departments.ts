// What the letters of a course number stand for: the headings of Part VI of BITS's Academic Bulletin 2025-26 (its first page
// lists them). BITS's own courses have only "BITS" there.
export const DEPARTMENTS: Record<string, string> = {
  AN: 'Aeronautics', BIO: 'Biological Sciences', BIOT: 'Biotechnology', BITS: 'Taught across departments', CE: 'Civil Engineering',
  CHE: 'Chemical Engineering', CHEM: 'Chemistry', CS: 'Computer Science', DE: 'Design Engineering', ECE: 'Electronics and Communication Engineering',
  ECOM: 'Electronics and Computer Engineering', ECON: 'Economics', EEE: 'Electrical and Electronics Engineering', FIN: 'Finance', GS: 'General Studies',
  HSS: 'Humanities and Social Sciences', INSTR: 'Instrumentation', IS: 'Information Systems', MATH: 'Mathematics', ME: 'Mechanical Engineering',
  MEL: 'Microelectronics', MF: 'Manufacturing Engineering', MGTS: 'Management', MPH: 'Public Health', MSE: 'Manufacturing Systems Engineering',
  MST: 'Materials Science and Technology', PHA: 'Pharmacy', PHY: 'Physics', SAN: 'Sanitation Science, Technology and Management',
};
export const prefix = (code: string) => code.split(' ')[0];
/** What the fold over a drawer's courses that aren't running says, when `on` of them are. */
export const resting = (off: number, on: number) => (on ? `${off} more that ${off === 1 ? "isn't" : "aren't"} running now` : 'Not running now');
