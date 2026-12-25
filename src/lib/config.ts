// Public settings, safe to ship to the browser. The publishable key only lets a page call the database
// functions in supabase/migrations, and each of those checks who is asking.
const env = import.meta.env;
export const SUPABASE_URL: string = env.PUBLIC_SUPABASE_URL || 'https://zoqvhessehpagknrodoe.supabase.co';
export const SUPABASE_KEY: string = env.PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_7JHgiwMb3opcDVI8Q6b-Hw_i9O7TJXv';
/** vercel | node | static. The static build (the offline copy) has no community or assistant. */
export const TARGET: string = env.PUBLIC_MM_TARGET || 'static';
export const LIVE = TARGET !== 'static';
/** Whether the handbook assistant had an API key when the site was built. Adding a key means redeploying, which rebuilds. */
export const AI_ON: boolean = env.PUBLIC_MM_AI === 'on';
/** Where the live site is, for links from the offline copy. */
export const LIVE_URL: string = env.PUBLIC_LIVE_URL || 'https://minormap.vercel.app';
/** Only BITS Pilani Google accounts can join. Kept in step with mm.settings.allowed_domains. */
export const DOMAIN = 'pilani.bits-pilani.ac.in';
/** Averages stay hidden until this many people have rated something. */
export const MIN_RATINGS = 5;
