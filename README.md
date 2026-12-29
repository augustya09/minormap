# minor.pilani

<a href="https://minorpilani.vercel.app">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png">
    <img src="docs/home-light.png" alt="The home page: the 23 minors at BITS Pilani as books on a shelf, with one pulled out">
  </picture>
</a>

An unofficial, student-made guide to the minors at BITS Pilani, at [minorpilani.vercel.app](https://minorpilani.vercel.app). It has every minor and course in BITS's 2025-26 bulletin, when each course runs and its textbooks from BITS's own timetables, the marks behind its grades from The Curve, lectures on YouTube, old question papers, and planning tools. It has no accounts: plans, grades and saved links stay in the visitor's browser.

Not affiliated with or endorsed by BITS Pilani.

It was called MinorMap until December 2026. The old address, minormap.vercel.app, belongs to the same Vercel project and must stay with it: it sends people on to the same page at the new address, with whatever they'd saved. The code for that is at the top of `src/layouts/Base.astro`. The name and both addresses are in `src/lib/address.mjs`. The database and its Worker are still called `minormap`, because renaming them would mean moving them.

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

`integrations/minormap.mjs` adds the server route, copies the text-recognition files for the past-paper tool into `public/ocr` (not in git), and writes the security headers, the way to the database, the pages that moved and the Mumbai region into the Vercel output. Scripts written straight into a page are allowed by their hash, which is worked out on every build.

When a page moves or goes, add its old address to `integrations/moved.mjs`, so that links to it still work.

## Where the facts come from

Everything is in `src/content`, as YAML that is checked on every build: a wrong course code, or a textbook from a timetable that isn't there, stops it.

| Files | Source |
|---|---|
| `minors/`, `courses.yaml` | BITS's Academic Bulletin 2025-26. |
| `rules.yaml` | Its Academic Regulations 2023, the bulletin, and the minors handbook of December 2022. |
| `prerequisites.yaml` | The bulletin and the handbook, which give only a few. |
| `timetables.yaml`, `textbooks.yaml` | The timetables BITS publishes each semester: Pilani from 2018-19, Hyderabad from 2024-25. The pages show Pilani's semesters only; Hyderabad's fill in textbooks that Pilani's don't name. Goa's don't seem to be public. |
| `grades.yaml` | [The Curve](https://curve.thepilani.online), a separate site. `scripts/grades.mjs` writes it. |
| `videos.yaml` | YouTube. Which videos suit which course is our own choice, and the site says so. |
| `papers.yaml` | Old question papers, answers, tutorials and lab sheets in a shared Google Drive folder, gathered from BITS's library and StudyDeck. |

A fact names its page, as `bulletin IV-129`, `regs 43` or `handbook 8`, and `src/lib/sources.ts` turns that into a link that opens BITS's PDF there. Each page ends with a line that says which of its facts come from where, and which parts are our own view.

To add a semester:

1. Download the timetable from [Pilani](https://academic.bits-pilani.ac.in/Institute_Important_Documents.aspx) or [Hyderabad](https://www.bits-pilani.ac.in/hyderabad/time-table/), then `pip install pdfplumber` and run `python3 scripts/read-timetable.py timetable.pdf Pilani 2026 2 <its address>`.
2. Add the row it prints above that campus's other rows in `timetables.yaml`. The course pages, minor pages, course list and planner all work from it.
3. The script also prints the PDF's textbooks for our courses. `textbooks.yaml` keeps one list per course and campus: the newest that names a book.
4. Pilani's newest row links to the page above, because the PDF's own address changes. Once there's a newer one, point the old row at the archive: `https://academic.bits-pilani.ac.in/Downloads/Time-Table/Old_Timetable/2025-26/I-Sem-2025-26.pdf`, and so on.
5. Change the date in `TIMETABLES` in `src/lib/data.ts`, and run `npm test`.

To change a course's videos, edit `videos.yaml`: its first lines say how. Then run `npm run check:videos`, which asks YouTube whether each one still exists and can be played on other sites. Run it now and then anyway, because videos get taken down.

To add a semester's grades once The Curve has them, run `npm run read:grades`, change the date in `CURVE` in `src/lib/sources.ts`, and run `npm test`. It reads one page a second, and stops if the site ever asks programs to stay out. The Curve doesn't say which campus its numbers are for or what the marks are out of, so the tests check every class against Pilani's own timetables. We keep only the lowest mark for each grade, and leave out classes so small that a cut-off is one person's marks. Its pages allow programs to read them but name no owner and no licence. If its makers object, leave only `[]` in `grades.yaml` and delete `tests/grades.test.ts`: every page then says there are no marks to show.

A video plays on the page in YouTube's own player, which loads only when someone presses it. The security headers let that player and Google Drive's viewer in, and nothing else from outside.

The past papers are links to files in a Google Drive folder that anyone with its link can open. `papers.yaml` lists them, and its first lines say how. A course page shows one in Drive's own viewer, which loads only when someone opens a paper; Google doesn't let another site's page read the files themselves. `npm run check:papers` asks Google whether each still opens for everyone. Run it now and then: the live-site job asks after only three. If the folder moves to another Google account, every file gets a new id, and the names in `papers.yaml` are there to match them up again. Before adding a file, open it: one with a student's name, ID number or marks on it stays out.

The papers belong to BITS and to whoever set them. If someone asks for one to go, take its line out. To take them all off, leave only `[]` in `papers.yaml`, and delete `tests/papers.test.ts` and the `reader` and `library` checks in `tests/browser/run.mjs`: every page then says there are none.

## Tests

```bash
npm test                                    # rules, planner, timetables, grades, videos, search, past papers, headers
npm run test:db                             # the database's functions, on the engine Cloudflare runs
npm run build:e2e && npm run test:e2e       # the built site in a real browser, with a stand-in for the database
npm run test:together                       # the built site on the real database functions
```

`test:db` and `test:together` need `npm ci` in `cloudflare/` first. Nothing in any of them touches the live database or YouTube.

The browser tests need Playwright with Chromium, which isn't in `package.json`: `npm install --no-save playwright@1.63.0 && npx playwright install chromium`.

GitHub runs all of it on every push (`.github/workflows/test.yml`) and opens the live site every six hours (`live.yml`). GitHub switches scheduled jobs off after 60 days without a commit; the Actions tab has a button to switch them back on.

## Environment variables (Vercel)

| Name | Required | Notes |
|---|---|---|
| `MM_API_URL` | No | The Worker's address. Defaults to the one in `astro.config.mjs`. |
| `PUBLIC_LIVE_URL` | No | Where the offline copy links to. |
| `SITE_URL` | No | Canonical URL; defaults to `HOME` in `src/lib/address.mjs`. |

## Database

Everything is in `cloudflare/`: the tables in `migrations`, the functions in `src/api.ts`. The site uses three of them: `send_feedback` (the “Report something wrong” form), `log_error` (script errors in visitors' browsers) and `heartbeat` (the health check). Browsers never talk to the Worker directly. The site passes the first two on, and no others: see `TO_DATABASE` in `integrations/minormap.mjs`. The Worker takes them only from the site's two addresses, `SITE` and `OLD_SITE` in `cloudflare/wrangler.jsonc`.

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

## Design

The site is a library shelf. Each minor is a book: closed, it's a name on a spine; pulled out, a cover and one sentence; opened, a contents page where every line gives its answer (`src/components/ui/Line.astro`) and opens for the rest. So a page shows little at once, and nothing is more than a press away.

- **Covers.** Each is a drawing worked out from its subject's own maths, in `src/figures`: two waves meeting for Physics, a frontier of portfolios for Finance. A minor's own page lets you change one thing in it. A course wears the cover of the minor it belongs to most, at a setting of its own.
- **Colour** comes from the books and from nowhere else. Their inks are in `src/figures/books.ts`. The pages around them are plain, links are underlined, and amber means “this can't be finished now”.
- **A new minor** needs a file in `src/content/minors`, a drawing in `src/figures` and a row in `books.ts`. The build stops if one is missing.

Whether a minor can be finished now is worked out, not written down: `src/lib/standing.ts` compares BITS's lists with the newest timetables on every build.

Every colour, size and corner is a named value in `src/styles/tokens.css`.

The lettering is cut from [Besley](https://github.com/indestructible-type/Besley) by Owen Earl and [Source Sans 3](https://github.com/adobe-fonts/source-sans) by Adobe (SIL Open Font Licence 1.1, in `src/fonts/OFL.txt`). “Source” is a reserved name, so the cut-down files go by names of their own.

## Generated files

- `docs/home-*.png`: the picture at the top of this page, a screenshot of the live home page at 1280 by 720.
- `public/og.png` and the app icons: taken from the site's own shelf and mark. After changing either, or the colours, run `node scripts/gen-brand.mjs http://127.0.0.1:4321` with `npm run build` done and `npm run preview` going.
- `src/fonts/*.woff2`: made by `scripts/make-fonts.py`, whose first lines say what it needs. `unicode-range` in `src/styles/tokens.css` lists the characters in each file. If the site starts using a new character, add it in both places.
- `cloudflare/migrations/0002_catalog.sql`: the minors and courses catalogue in the database, built by `scripts/gen-catalog-sql.mjs` from `src/content`. Only the health check counts it now, so it needn't follow every change.
