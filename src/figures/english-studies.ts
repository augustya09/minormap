import { fill, n, stroke, type Figure } from './kit.ts';
// Three sonnets, word by word: each bar is as long as its word. The curves join the lines that rhyme. The poems are by
// Shakespeare (number 18), Milton (On His Blindness) and Spenser (Amoretti 75).
const POEMS = [
  { by: 'Shakespeare', gaps: [4, 8, 12], rhyme: 'ABABCDCDEFEFGG', text: `Shall I compare thee to a summer's day?
Thou art more lovely and more temperate:
Rough winds do shake the darling buds of May,
And summer's lease hath all too short a date:
Sometime too hot the eye of heaven shines,
And often is his gold complexion dimm'd;
And every fair from fair sometime declines,
By chance, or nature's changing course, untrimm'd;
But thy eternal summer shall not fade
Nor lose possession of that fair thou ow'st;
Nor shall Death brag thou wander'st in his shade,
When in eternal lines to time thou grow'st;
So long as men can breathe, or eyes can see,
So long lives this, and this gives life to thee.` },
  { by: 'Milton', gaps: [8], rhyme: 'ABBAABBACDECDE', text: `When I consider how my light is spent,
Ere half my days, in this dark world and wide,
And that one Talent which is death to hide
Lodged with me useless, though my Soul more bent
To serve therewith my Maker, and present
My true account, lest he returning chide;
Doth God exact day-labour, light denied?
I fondly ask. But patience, to prevent
That murmur, soon replies, God doth not need
Either man's work or his own gifts; who best
Bear his mild yoke, they serve him best. His state
Is Kingly. Thousands at his bidding speed
And post o'er Land and Ocean without rest:
They also serve who only stand and wait.` },
  { by: 'Spenser', gaps: [4, 8, 12], rhyme: 'ABABBCBCCDCDEE', text: `One day I wrote her name upon the strand,
But came the waves and washed it away:
Again I wrote it with a second hand,
But came the tide, and made my pains his prey.
Vain man, said she, that dost in vain assay
A mortal thing so to immortalize;
For I myself shall like to this decay,
And eke my name be wiped out likewise.
Not so, quod I, let baser things devise
To die in dust, but you shall live by fame:
My verse your virtues rare shall eternize,
And in the heavens write your glorious name:
Where whenas death shall all the world subdue,
Our love shall live, and later life renew.` },
];
export default {
  says: 'The words of a sonnet as bars. The curves join the lines that rhyme.',
  knob: { name: 'Whose sonnet', min: 0, max: 2, step: 1, at: 0, read: (v) => POEMS[v].by },
  draw(v, { paper, spot }) {
    const { text, rhyme, gaps } = POEMS[v], L = 44, W = 8.3, H = 17;
    let y = 58;
    const rows = text.split('\n').map((t, i) => { if (i) y += gaps.includes(i) ? 48 : 33; return { y, words: t.split(/[\s-]+/).map((w) => w.replace(/[^A-Za-z']/g, '').length) }; });
    let plain = '', last = '', right: number[] = [];
    rows.forEach(({ y, words }) => {
      let x = L;
      words.forEach((c, i) => { const bar = `M${n(x)} ${n(y)}h${n(c * W)}v${H}h${n(-c * W)}z`; if (i === words.length - 1) last += bar; else plain += bar; x += c * W + 6.5; });
      right.push(x - 6.5);
    });
    let arcs = ''; const seen: Record<string, number> = {};
    [...rhyme].forEach((c, i) => {
      const j = seen[c];
      if (j !== undefined) { const a = rows[j].y + H / 2, b = rows[i].y + H / 2, x = Math.max(...right) + 16, h = (b - a) / 2; arcs += `M${n(right[j] + 8)} ${n(a)}H${n(x)}a${n(h)} ${n(h)} 0 0 1 0 ${n(2 * h)}H${n(right[i] + 8)}`; }
      seen[c] = i;
    });
    return fill(plain, paper) + fill(last, spot) + stroke(arcs, spot, 4);
  },
} satisfies Figure;
