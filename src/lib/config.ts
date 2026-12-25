// Settings the pages use. All of them are public.
const env = import.meta.env;
/** vercel | node | static. The static build (the offline copy) has no community or assistant. */
export const TARGET: string = env.PUBLIC_MM_TARGET || 'static';
export const LIVE = TARGET !== 'static';
/** Whether the handbook assistant had an API key when the site was built. Adding a key means redeploying, which rebuilds. */
export const AI_ON: boolean = env.PUBLIC_MM_AI === 'on';
/** Where the live site is, for links from the offline copy. */
export const LIVE_URL: string = env.PUBLIC_LIVE_URL || 'https://minormap.vercel.app';
/** Only BITS Pilani Google accounts can join. Kept in step with settings.allowed_domains in the database. */
export const DOMAIN = 'pilani.bits-pilani.ac.in';
/** Averages stay hidden until this many people have rated something. */
export const MIN_RATINGS = 5;
