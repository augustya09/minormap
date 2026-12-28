// How wide each letter of the title typeface is, in hundredths of its size: Besley, at the weight and spacing of a page's title.
const LOWER = [57, 65, 55, 65, 55, 39, 61, 66, 34, 30, 64, 33, 95, 68, 57, 65, 64, 51, 51, 37, 67, 59, 86, 60, 63, 54];
const UPPER = [87, 76, 80, 83, 76, 73, 87, 90, 43, 60, 88, 72, 106, 88, 83, 70, 83, 80, 67, 77, 85, 87, 119, 87, 79, 75];
const wide = (c: string) => { const i = c.charCodeAt(0); return LOWER[i - 97] ?? UPPER[i - 65] ?? 60; };

/** How wide the widest word of a title is, in ems. A title is set as large as that word allows. The 3% is for screens that round every
    letter to whole pixels. Below about 20px that takes 7%, so names set that small are given a little less than the room there is. */
export const widest = (title: string) => Math.max(...title.match(/[^\s-]+-?/g)!.map((w) => [...w].reduce((n, c) => n + wide(c), 0))) * 0.0103;

/** How long a whole name is, in ems, at the plain spacing that a spine has. */
export const long = (name: string) => [...name].reduce((n, c) => n + (c === ' ' ? 30 : c === ',' ? 28 : wide(c) + 1.2), 0) / 100;

// Where the long words in the names of minors and courses may be divided. Browsers that hyphenate leave out words with a capital.
const STEM = /^(?:Adminis|Adver|Aero|Appli|Appre|Archi|Astro|Atmos|Bio|Character|Communi|Compar|Compu|Contem|Cryptog|Deriva|Develop|Dictator|Eco(?=cri)|Econo|Electro|Elec|Engi|Entre|Environ|Fabri|Founda|Funda|Globali|Infor|Instrumen|Intel(?=lig)|Inter|Intro|Linguis|Litera|Macro|Manage|Manufac|Mathe|Mecha|Micro|Nano|Negotia|Neuro|Optimi|Organi|Partici|Post|Procure|Profes|Program|Recom|Reinforce|Reli|Semi|Shake|Statis|Supra|Sustain|Tech)(?=[a-z]{4})/;
/** Text for a column that may be too narrow for its long words: each gets a hyphen that shows only where a line has to break. */
export const soft = (text: string) => text.replace(/[A-Za-z]{10,}/g, (w) => w.replace(STEM, '$&\u00ad').replace(/\u00ad(?:bio(?=tech)|econo(?=met)|preneur(?=ship))/, '$&\u00ad'));
