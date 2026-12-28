import { fill, line, n, range, stroke, type Figure } from './kit.ts';
// A project plan. The marked tasks are the critical path: the longest chain of tasks that wait for each other. A task off that
// path can slip a little and nobody notices. Slip further, and it becomes the critical path.
type Task = { long: number; after: number[] };
const TASKS: Task[] = [{ long: 4, after: [] }, { long: 2, after: [0] }, { long: 5, after: [0] }, { long: 3, after: [1] }, { long: 4, after: [2] }, { long: 1, after: [3] }, { long: 4, after: [4, 5] }, { long: 3, after: [4] }, { long: 4, after: [6] }, { long: 2, after: [7, 8] }];
const LATE = 1; // the task that slips
export function plan(slip: number) {
  const from: number[] = [], to: number[] = [];
  TASKS.forEach((t, i) => { from[i] = Math.max(0, ...t.after.map((a) => to[a])) + (i === LATE ? slip : 0); to[i] = from[i] + t.long; });
  const end = Math.max(...to), critical = new Set<number>();
  const back = (i: number) => { critical.add(i); TASKS[i].after.filter((a) => to[a] === from[i] - (i === LATE ? slip : 0)).forEach(back); };
  back(TASKS.length - 1);
  return { from, to, end, critical };
}
const usual = plan(0).end;
export default {
  says: 'A plan of ten tasks. The marked ones decide when it ends.',
  knob: { name: 'How late the second task starts', min: 0, max: 7, step: 1, at: 0, read: (v) => { const d = plan(v).end - usual; return d ? `The end slips ${d} ${d === 1 ? 'week' : 'weeks'}` : 'The end stays put'; } },
  draw(v, { paper, deep, spot }) {
    const { from, to, end, critical } = plan(v), W = 21, H = 34, x = (w: number) => 28 + w * W, y = (i: number) => 30 + i * 55;
    const bar = (i: number) => `M${n(x(from[i]))} ${y(i)}H${n(x(to[i]))}v${H}H${n(x(from[i]))}z`;
    const links = TASKS.flatMap((t, i) => t.after.map((a) => `M${n(x(to[a]) - 5)} ${y(a) + H}V${y(i) + H / 2}H${n(x(from[i]))}`));
    return stroke(range(14).map((k) => line([[x(k * 2), 0], [x(k * 2), 600]])).join(''), deep, 2)
      + stroke(links.join(''), paper, 3) + fill(range(10).filter((i) => !critical.has(i)).map(bar).join(''), paper) + fill([...critical].map(bar).join(''), spot)
      + stroke(line([[x(end), 0], [x(end), 600]]), spot, 4);
  },
} satisfies Figure;
