// Settings the pages use. All of them are public.
const env = import.meta.env;
/** False in the static build (the offline copy), which has no server behind it. */
export const LIVE: boolean = (env.PUBLIC_MM_TARGET || 'static') !== 'static';
/** Where the live site is, for links from the offline copy. */
export const LIVE_URL: string = env.PUBLIC_LIVE_URL || 'https://minormap.vercel.app';
