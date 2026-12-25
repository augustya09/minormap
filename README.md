# MinorMap

An unofficial, student-made guide to the minor programmes at BITS Pilani: every minor and course from the minors handbook (Dec 2022), planning tools, a community where seniors answer questions and rate courses, and a handbook assistant that answers with page citations.

Not affiliated with or endorsed by BITS Pilani.

## Stack

- [Astro](https://astro.build) with Preact islands. Pages are static, apart from the few things that need a server:
  - `/community/thread/`, so a shared link shows its question and a missing thread is a real 404
  - `/api/assistant`, the handbook assistant
  - `/api/health`, which asks the database whether it is up and clears out old rows. Vercel calls it once a day.
  - `/sitemap-threads.xml`
- [Supabase](https://supabase.com) for sign-in (Google, BITS Pilani accounts only) and the community database. All tables live in a private `mm` schema; the browser can only call the functions in `supabase/migrations`, and each one checks who is asking.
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

`integrations/minormap.mjs` adds the server routes, copies the text-recognition files for the past-paper tool into `public/ocr` (not in git), and writes the security headers, the daily health check and the Mumbai region into the Vercel output. Scripts written straight into a page are allowed by their hash, which is worked out on every build.

## Tests

```bash
npm test                                    # rules, planner, search, past papers, headers
npm run build:e2e && npm run test:e2e       # the built site in a real browser, against stand-ins for Supabase and Claude
PGHOST=localhost PGUSER=postgres npm run test:db   # the database functions, in a throwaway local database
```

The browser tests need Playwright with Chromium, which isn't in `package.json`: `npm install --no-save playwright@1.63.0 && npx playwright install chromium`.

GitHub runs all of it on every push (`.github/workflows/test.yml`) and opens the live site every six hours (`live.yml`). GitHub switches scheduled jobs off after 60 days without a commit; the Actions tab has a button to switch them back on.

## Environment variables (Vercel)

| Name | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | For the assistant | Server-only. Without it the assistant says it isn't switched on yet and nothing links to it. Redeploy after adding it. |
| `PUBLIC_SUPABASE_URL` | No | Defaults to the project in `src/lib/config.ts`. |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No | Publishable (public) key; defaults as above. |
| `PUBLIC_LIVE_URL` | No | Where the offline copy links to. |
| `SITE_URL` | No | Canonical URL; defaults to the Vercel production URL. |

## Database

Migrations in `supabase/migrations` are applied in order. `supabase/tests/community_test.sql` exercises the functions with simulated users and rolls everything back; it ends by raising an exception that carries the results. `supabase/tests/run.sh` runs it against a throwaway local database.

Sign-ups must come through Google with an allowed address; the database refuses anything else, even if email sign-up is left on in Supabase. The first moderator is set by hand: `update mm.profiles set role = 'admin' where handle = '...'`. After that, admins can do it on the moderation page, which also has reports, messages from visitors, appeals, and errors from people's browsers.

Daily limits for the assistant, how many ratings are needed before averages show, and the allowed email domains live in the `mm.settings` row.

## Generated files

- `src/generated/handbook.json`: the handbook text the assistant reads, built by `scripts/gen-knowledge.mjs` from the extracted handbook text (not in this repo).
- `supabase/migrations/0002_catalog.sql`: the minors and courses catalogue, built by `scripts/gen-catalog-sql.mjs` from `src/content`.
