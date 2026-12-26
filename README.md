# MinorMap

An unofficial, student-made guide to the minor programmes at BITS Pilani: every minor and course from the minors handbook (Dec 2022), planning tools, a community where seniors answer questions and rate courses, and a handbook assistant that answers with page citations.

Not affiliated with or endorsed by BITS Pilani.

## Stack

- [Astro](https://astro.build) with Preact islands. Pages are static, apart from the few things that need a server:
  - `/community/thread/`, so a shared link shows its question and a missing thread is a real 404
  - `/api/assistant`, the handbook assistant
  - `/api/health`, which asks the database whether it is up
  - `/sitemap-threads.xml`
- [Cloudflare](https://developers.cloudflare.com/d1/) for the community database (D1) and, in front of it, a Worker that holds sign-in (Google, BITS Pilani accounts only) and every function the site can call. Each function checks who is asking. It lives in `cloudflare/`.
- [Claude](https://platform.claude.com) for the handbook assistant (`/api/assistant`).
- Hosted on [Vercel](https://vercel.com).

## Build targets

`MM_TARGET` picks the build. On Vercel it defaults to `vercel`; elsewhere to `static`.

| Target | What you get |
|---|---|
| `vercel` | Static pages plus the assistant function. Used in production. |
| `node` | The same, served by Node, for local end-to-end tests. |
| `static` | Pages only (the offline copy). Community features say they're live on the website. |

```bash
npm install
npm run dev                         # local development (static target)
MM_TARGET=node npm run build        # server build; run with: node dist/server/entry.mjs
npm run export:artifact             # offline copy in artifact/
```

`integrations/minormap.mjs` adds the server routes, copies the text-recognition files for the past-paper tool into `public/ocr` (not in git), and writes the security headers, the way to the database and the Mumbai region into the Vercel output. Scripts written straight into a page are allowed by their hash, which is worked out on every build.

## Tests

```bash
npm test                                    # rules, planner, search, past papers, headers
npm run test:db                             # the database's functions and sign-in, on the engine Cloudflare runs
npm run build:e2e && npm run test:e2e       # the built site in a real browser, with stand-ins for the database and Claude
npm run test:together                       # the built site on the real database functions; only Google is a stand-in
```

`test:db` and `test:together` need `npm ci` in `cloudflare/` first. Nothing in any of them touches a real account or the live database.

The browser tests need Playwright with Chromium, which isn't in `package.json`: `npm install --no-save playwright@1.63.0 && npx playwright install chromium`.

GitHub runs all of it on every push (`.github/workflows/test.yml`) and opens the live site every six hours (`live.yml`). GitHub switches scheduled jobs off after 60 days without a commit; the Actions tab has a button to switch them back on.

## Environment variables (Vercel)

| Name | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | For the assistant | Server-only. Without it the assistant says it isn't switched on yet and nothing links to it. Redeploy after adding it. |
| `MM_API_URL` | No | The Worker's address. Defaults to the one in `astro.config.mjs`. |
| `PUBLIC_LIVE_URL` | No | Where the offline copy links to. |
| `SITE_URL` | No | Canonical URL; defaults to the Vercel production URL. |

## Database

Everything is in `cloudflare/`: the tables in `migrations`, the functions in `src/api.ts`, sign-in in `src/auth.ts`. Browsers never talk to it directly. The site passes `/api/rpc/<name>` and `/api/auth/*` on to the Worker, so sign-in cookies belong to the site itself.

```bash
cd cloudflare && npm ci
npx wrangler login
npm run deploy                              # applies new migrations, then puts the Worker live
```

Things to know:

- **Google sign-in** needs an OAuth client whose redirect address is `https://<site>/api/auth/callback`. Put its ID and secret in the Worker's settings as the secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Until both are there, the site says sign-in isn't open yet.
- **The first moderator** is set by hand, in the D1 console: `update profiles set role = 'admin' where handle = '...'`. After that, admins can do it on the moderation page, which also has reports, messages from visitors, appeals, and errors from people's browsers.
- **Settings** live in the `settings` row: daily limits for the assistant, how many ratings are needed before averages show, and the allowed email domains.
- **Changing tables**: add a new numbered file to `migrations`. Files that have been applied are never run again.
- **Undoing a mistake**: `npx wrangler d1 time-travel restore minormap --timestamp=...` goes back to any minute of the last 7 days (30 on a paid plan).
- **Exporting**: D1 can't export a database that has a search index. `drop table posts_fts`, export, then create it again with the line from `0001_schema.sql` and fill it: `insert into posts_fts (rowid, title, course, body) select id, title, coalesce(course_code, ''), body from posts`. Nobody can post in between.
- **Working locally**: `npm run dev` in `cloudflare/` starts the Worker on port 8787, and `MM_TARGET=node MM_API_URL=http://localhost:8787 npm run dev` starts the site on top of it.

A job in the Worker clears out old rows every night.

## Design

The site is drawn as the station it describes: yellow says where you are, black is what you can press, and a line's colour says which minor. Every colour, size and corner is a named value in `src/styles/tokens.css`, and `/styleguide/` shows them all, with contrast worked out on every build.

The lettering is [Anek Latin](https://github.com/EkType/Anek) by Ek Type (SIL Open Font Licence 1.1, in `src/fonts/OFL.txt`), cut down to the characters the site uses.

## Generated files

- `public/og.png` and the app icons: the share picture and icons, drawn from the site's own lettering and map. After changing the map, the logo or the colours, run `node scripts/gen-brand.mjs http://localhost:4321` with `npm run dev` going.
- `src/fonts/*.woff2`: made with [fontTools](https://github.com/fonttools/fonttools) from Anek Latin's variable font, keeping weights 400 to 800 and widths 75 to 125. `unicode-range` in `src/styles/tokens.css` lists the characters in each file. If the site starts using a new character, add it to one of them.
- `src/generated/handbook.json`: the handbook text the assistant reads, built by `scripts/gen-knowledge.mjs` from the extracted handbook text (not in this repo).
- `cloudflare/migrations/0002_catalog.sql`: the minors and courses catalogue, built by `scripts/gen-catalog-sql.mjs` from `src/content`. After changing `src/content`, write the output to a new migration: `node scripts/gen-catalog-sql.mjs 0003_catalog_update.sql`.
