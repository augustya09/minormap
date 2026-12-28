import { fill, line, range, stroke, type Figure, type P } from './kit.ts';
// The cobweb model. This year's price decides how much sellers grow for next year, and how much they bring decides the next
// price. When sellers react less sharply than buyers, the price closes in on the point where demand and supply cross.
export default {
  says: "A price finding its level: this year's price decides next year's crop, which decides the next price.",
  knob: { name: 'How sharply sellers react', min: 60, max: 106, step: 2, at: 84, read: (v) => (v < 100 ? 'It settles' : v > 100 ? 'It never settles' : 'It goes round for ever') },
  draw(v, { paper, deep, spot }) {
    const X = 300, Y = 300, k = v / 100, s = Math.sqrt(k), t = 1 / s, far = 420;
    const web: P[] = [];
    // Out from the crossing when it doesn't settle, in from the edge when it does.
    for (let q = k > 1 ? -36 : -272, i = 0; i < 40 && Math.abs(q) > 4 && Math.abs(q) < 900; q *= -k, i++) web.push([X + q, Y + s * q], [X - k * q, Y + s * q]);
    const loops = range(Math.floor(web.length / 4)).map((i) => web.slice(i * 4, i * 4 + 4));
    return stroke(line([[X - far, Y - s * far], [X + far, Y + s * far]]) + line([[X - far, Y + t * far], [X + far, Y - t * far]]), deep, 9)
      + loops.map((c, i) => (i % 2 ? '' : fill(line([c[0], c[1], c[2], c[3]], true), deep, ' opacity=".55"'))).join('')
      + stroke(line(web), paper, 7) + `<circle cx="${X}" cy="${Y}" r="11" fill="${spot}"/>`;
  },
} satisfies Figure;
