// Lectures on YouTube that we recommend. A pick is a playlist, or a single video where we found no good playlist.
export type Video = { list?: string; video?: string; title: string; by: string; /** what a course should know about this one */ note?: string };

/** Its page on YouTube. */
export const pageOf = (v: Video) => `https://www.youtube.com/${v.list ? `playlist?list=${v.list}` : `watch?v=${v.video}`}`;
/** The player that runs it inside our page: YouTube's own, from the address that sets no cookies until something is played. */
export const playerOf = (v: Video) => `https://www.youtube-nocookie.com/embed/${v.list ? `videoseries?list=${v.list}&` : `${v.video}?`}autoplay=1&playsinline=1&rel=0`;

/** One entry of a row's "for" in videos.yaml: a course code, or a code with a note, as in { GS F322: The cinema half }. */
export const forCourse = (x: string | Record<string, string>): [code: string, note?: string] => (typeof x === 'string' ? [x] : (Object.entries(x)[0] as [string, string]));
