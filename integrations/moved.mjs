// Pages that used to exist, and the ones that hold their contents now, so an old link or bookmark still lands in the right place.
// Where the new address has no #part of its own, the browser keeps the old link's: /guides/glossary/#cdc opens /rules/#cdc.
export const MOVED = {
  '/minors': '/',
  '/guides': '/rules/',
  '/guides/minors-101': '/rules/',
  '/guides/rules': '/rules/',
  '/guides/deadlines': '/rules/#declare',
  '/guides/myths': '/rules/',
  '/guides/glossary': '/rules/',
  '/guides/show-it': '/plan/track/',
  '/sources': '/about/#sources',
  '/contribute': '/about/#report',
};

/** The same for Vercel. Astro's own routes there miss an address that ends in a slash, and that is how every old link was written.
    Browsers keep a 301 for good unless told otherwise, so these say a day, in case one of the pages comes back. */
export const movedRoutes = Object.entries(MOVED).map(([from, to]) => ({ src: `^${from}/?$`, headers: { Location: to, 'cache-control': 'public, max-age=86400' }, status: 301 }));
