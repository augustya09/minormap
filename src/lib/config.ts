// Settings the pages use. All of them are public.
const env = import.meta.env;
/** False in the static build (the offline copy), which has no server behind it. */
export const LIVE: boolean = (env.PUBLIC_MM_TARGET || 'static') !== 'static';
export { HOME, NAME } from './address.mjs';
