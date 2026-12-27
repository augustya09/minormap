# MinorMap

An unofficial, student-made guide to the minor programmes at BITS Pilani: every minor and course from the minors handbook (Dec 2022), when each course runs and its textbooks from BITS's own timetables, and planning tools. It has no accounts: plans, shortlists and saved links stay in the visitor's browser.

Not affiliated with or endorsed by BITS Pilani.

## Stack

- [Astro](https://astro.build) with Preact islands. Every page is static. The one thing that needs a server is `/api/health`, which asks the database whether it is up.
- [Cloudflare](https://developers.cloudflare.com/d1/) for a small database (D1) that keeps problem reports and counts script errors, with a Worker in front of it. It lives in `cloudflare/`.
- Hosted on [Vercel](https://vercel.com).

## Build targets

`MM_TARGET` picks the build. On Vercel it defaults to `vercel`; elsewhere to `static`.

| Target | What you get |
|---|---|
| `vercel` | Static pages plus the health check. Used in production. |
| `node` | The same, served by Node, for local end-to-end tests. |
| `static` | Pages only (the offline copy). |

```bash
npm install
npm run dev                         # local development (static target)
MM_TARGET=node npm run build        # server build; run with: node dist/server/entry.mjs
npm run export:artifact             # offline copy in artifact/
```

`integrations/minormap.mjs` adds the server route, copies the text-recognition files for the past-paper tool into `public/ocr` (not in git), and writes the security headers, the way to the database and the Mumbai region into the Vercel output. Scripts written straight into a page are allowed by their hash, which is worked out on every build.

## Where the facts come from

Everything is in `src/content`, as YAML that is checked on every build: a wrong course code, or a textbook from a timetable that isn't there, stops it.

| Files | Source |
|---|---|
| `timetables.yaml`, `textbooks.yaml` | The timetables BITS publishes each semester: Pilani from 2018-19, Hyderabad from 2024-25. Goa's don't seem to be public. |
| `papers.yaml` | The libraries' own pages of past papers. The site links to them and copies nothing. |
| `studydeck.yaml` | How many files StudyDeck has for each course: see [What StudyDeck has](#what-studydeck-has). |
| The rest | The minors handbook (Dec 2022), with page numbers. Our own summaries are marked as ours. |

To add a semester:

1. Download the timetable from [Pilani](https://academic.bits-pilani.ac.in/Institute_Important_Documents.aspx) or [Hyderabad](https://www.bits-pilani.ac.in/hyderabad/time-table/), then `pip install pdfplumber` and run `python3 scripts/read-timetable.py timetable.pdf Pilani 2026 2 <its address>`.
2. Add the row it prints above that campus's other rows in `timetables.yaml`. The course pages, minor pages, filters and planner all work from it.
3. The script also prints the PDF's textbooks for our courses. `textbooks.yaml` keeps one list per course and campus: the newest that names a book.
4. Pilani's newest row links to the page above, because the PDF's own address changes. Once there's a newer one, point the old row at the archive: `https://academic.bits-pilani.ac.in/Downloads/Time-Table/Old_Timetable/2025-26/I-Sem-2025-26.pdf`, and so on.
5. Change the date in `TIMETABLES` in `src/lib/data.ts`, and run `npm test`.

## Tests

```bash
npm test                                    # rules, planner, timetables, StudyDeck, search, past papers, headers
npm run test:db                             # the database's functions, on the engine Cloudflare runs
npm run build:e2e && npm run test:e2e       # the built site in a real browser, with a stand-in for the database
npm run test:together                       # the built site on the real database functions
```

`test:db` and `test:together` need `npm ci` in `cloudflare/` first. Nothing in any of them touches the live database.

The browser tests need Playwright with Chromium, which isn't in `package.json`: `npm install --no-save playwright@1.63.0 && npx playwright install chromium`.

GitHub runs all of it on every push (`.github/workflows/test.yml`) and opens the live site every six hours (`live.yml`). GitHub switches scheduled jobs off after 60 days without a commit; the Actions tab has a button to switch them back on.

## Environment variables (Vercel)

| Name | Required | Notes |
|---|---|---|
| `MM_API_URL` | No | The Worker's address. Defaults to the one in `astro.config.mjs`. |
| `PUBLIC_LIVE_URL` | No | Where the offline copy links to. |
| `SITE_URL` | No | Canonical URL; defaults to the Vercel production URL. |

## Database

Everything is in `cloudflare/`: the tables in `migrations`, the functions in `src/api.ts`. The site uses three of them: `send_feedback` (the “Report something wrong” form), `log_error` (script errors in visitors' browsers) and `heartbeat` (the health check). Browsers never talk to the Worker directly. The site passes the first two on, and no others: see `TO_DATABASE` in `integrations/minormap.mjs`.

The rest of the Worker, with its sign-in and most of the tables, belonged to a community that was taken off the site on 27 December 2026. Nothing on the site calls it and its tables are empty. To bring the community back, revert the commit that removed it: `git log -- src/islands/community`.

To read what visitors send, open the `minormap` database's console in the Cloudflare dashboard:

```sql
select id, created_at, page, message from feedback where resolved_at is null order by id desc;
-- once a report has been dealt with, mark it, and it's deleted 180 days later:
update feedback set resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where id = 1;

select last_at, n, page, message from errors order by last_at desc;
```

To put a change to the Worker live:

```bash
cd cloudflare && npm ci
npx wrangler login
npm run deploy                              # applies new migrations, then puts the Worker live
```

Things to know:

- **Changing tables**: add a new numbered file to `migrations`. Files that have been applied are never run again.
- **Undoing a mistake**: `npx wrangler d1 time-travel restore minormap --timestamp=...` goes back to any minute of the last 7 days (30 on a paid plan).
- **Exporting**: D1 can't export a database that has a search index. `drop table posts_fts`, export, then create it again with the line from `0001_schema.sql` and fill it: `insert into posts_fts (rowid, title, course, body) select id, title, coalesce(course_code, ''), body from posts`.
- **Working locally**: `npm run dev` in `cloudflare/` starts the Worker on port 8787, and `MM_TARGET=node MM_API_URL=http://localhost:8787 npm run dev` starts the site on top of it.

A job in the Worker clears out old rows every night.

## What StudyDeck has

The Study page, and a section on every course and minor page, say what [StudyDeck](https://studydeck.bits-sutechteam.org/resources) has for each course. The numbers are in `src/content/studydeck.yaml`, and the date they were counted is in `src/lib/studydeck.ts`.

StudyDeck is run by the Students' Union Technical Team for signed-in BITS students, and this site is open to everyone. So only counts belong here. Don't add its files, the names of files or folders (many carry a student's name), who uploaded them, or its download links, which are tied to the account that made them and stop working after a while. The build refuses any field that isn't a count or a semester.

To count again, sign in to StudyDeck, go through each course's Documents and Videos, then change the numbers and the date.

## Design

The site is drawn as the station it describes: yellow says where you are, black is what you can press, and a line's colour says which minor. Every colour, size and corner is a named value in `src/styles/tokens.css`, and `/styleguide/` shows them all, with contrast worked out on every build.

The lettering is [Anek Latin](https://github.com/EkType/Anek) by Ek Type (SIL Open Font Licence 1.1, in `src/fonts/OFL.txt`), cut down to the characters the site uses.

## Generated files

- `public/og.png` and the app icons: the share picture and icons, drawn from the site's own lettering and map. After changing the map, the logo or the colours, run `node scripts/gen-brand.mjs http://localhost:4321` with `npm run dev` going.
- `src/fonts/*.woff2`: made with [fontTools](https://github.com/fonttools/fonttools) from Anek Latin's variable font, keeping weights 400 to 800 and widths 75 to 125. `unicode-range` in `src/styles/tokens.css` lists the characters in each file. If the site starts using a new character, add it to one of them.
- `cloudflare/migrations/0002_catalog.sql`: the minors and courses catalogue in the database, built by `scripts/gen-catalog-sql.mjs` from `src/content`. Only the health check counts it now, so it needn't follow every change.
