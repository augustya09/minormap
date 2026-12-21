# MinorMap

An unofficial, student-made guide to the minor programmes at BITS Pilani: every minor and course from the minors handbook (Dec 2022), planning tools, a community where seniors answer questions and rate courses, and a handbook assistant that answers with page citations.

Not affiliated with or endorsed by BITS Pilani.

## Stack

- [Astro](https://astro.build) with Preact islands. Pages are static; the only server code is `src/server/assistant.ts`.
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
npm test                            # unit tests
npm run export:artifact             # offline copy in artifact/
```

## Environment variables (Vercel)

| Name | Required | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | For the assistant | Server-only. Without it the assistant says it isn't switched on yet. |
| `PUBLIC_SUPABASE_URL` | No | Defaults to the project in `src/lib/config.ts`. |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | No | Publishable (public) key; defaults as above. |
| `PUBLIC_LIVE_URL` | No | Where the offline copy links to. |
| `SITE_URL` | No | Canonical URL; defaults to the Vercel production URL. |

## Database

Migrations in `supabase/migrations` are applied in order. `supabase/tests/community_test.sql` exercises the functions with simulated users and rolls everything back; it ends by raising an exception that carries the results.

Daily limits (posts, votes, assistant questions) and the allowed email domains live in the `mm.settings` row.

## Generated files

- `src/generated/handbook.json`: the handbook text the assistant reads, built by `scripts/gen-knowledge.mjs` from the extracted handbook text (not in this repo).
- `supabase/migrations/0002_catalog.sql`: the minors and courses catalogue, built by `scripts/gen-catalog-sql.mjs` from `src/content`.
