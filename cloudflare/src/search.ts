// Turns what someone typed into a search the database understands (SQLite FTS5).
//   machine learning     both words, in any form ("learn" finds "learning")
//   "credit cap"         those words together
//   finance -econ        without the second word
//   robotics or physics  either
// Every word goes in quotes, so nothing typed can be read as a command.
const COMMON = new Set('a an and are as at be been but by can did do does for from had has have how i if in is it its me my of on or our should so than that the their them there they this to was we were what when where which who why will with would you your'.split(' '));

export function searchQuery(typed: string): string | null {
  type Group = { yes: string[]; common: string[]; no: string[] };
  const groups: Group[] = [{ yes: [], common: [], no: [] }];
  for (const [, minus, quoted, plain] of typed.slice(0, 200).matchAll(/(-?)(?:"([^"]*)"|([^\s"]+))/g)) {
    if (!minus && plain?.toLowerCase() === 'or') { groups.push({ yes: [], common: [], no: [] }); continue; }
    const words = (quoted ?? plain).match(/[\p{L}\p{N}]+/gu);
    if (!words) continue;
    const g = groups[groups.length - 1], term = `"${words.join(' ')}"`;
    if (minus) g.no.push(term);
    else if (quoted === undefined && words.length === 1 && COMMON.has(words[0].toLowerCase())) g.common.push(term);
    else g.yes.push(term);
  }
  const parts = groups.flatMap((g) => {
    const yes = g.yes.length ? g.yes : g.common; // "is it" on its own is still a search
    return yes.length ? [`(${yes.join(' AND ')})${g.no.length ? ` NOT (${g.no.join(' OR ')})` : ''}`] : [];
  });
  return parts.length ? parts.map((p) => `(${p})`).join(' OR ') : null;
}
