"""Reads one BITS timetable PDF. Prints the row to add to src/content/timetables.yaml, then what the PDF's list
of textbooks says about each of our courses, with the page, for src/content/textbooks.yaml.

    pip install pdfplumber
    python3 scripts/read-timetable.py timetable.pdf Pilani 2026 2 https://the.address/it/came/from.pdf

2026 is the year the academic year starts in, and the 2 can be 1, 2 or summer. It takes a few seconds.
Check a few courses against the PDF by eye before adding anything: the layout has changed over the years.
"""
import re, sys, textwrap
from multiprocessing import Pool
from pathlib import Path
import pdfplumber

CATALOGUE = Path(__file__).parent.parent / 'src/content/courses.yaml'
CODE = re.compile(r'([A-Z]{2,5}) ?([A-Z]) ?(\d{3})')


def code(cell):
    m = CODE.fullmatch(re.sub(r'\s+', ' ', cell).strip().upper())
    return f'{m[1]} {m[2]}{m[3]}' if m else None


def read(job):
    pdf, first, step = job
    rows = []
    with pdfplumber.open(pdf) as doc:
        for i in range(first, len(doc.pages), step):
            rows += [(i + 1, [re.sub(r'[ \t]+', ' ', c or '').strip() for c in r]) for t in doc.pages[i].extract_tables() or [] for r in t]
            doc.pages[i].close()
    return rows


def main(pdf, campus, year, sem, url):
    with Pool(4) as pool:
        rows = sorted((r for part in pool.map(read, [(pdf, k, 4) for k in range(4)]) for r in part), key=lambda r: r[0])
    ours = re.findall(r'code: ([A-Z]+ [A-Z]\d{3})', CATALOGUE.read_text())
    sections, books, table, now = {}, {}, None, None
    for page, cells in rows:
        flat = re.sub(r'\s+', ' ', ' '.join(cells)).upper()
        if 'INSTRUCTOR' in flat and 'COURSE NO' in flat and len(cells) >= 12: table = 'courses'; continue
        if re.search(r'TEXT ?BOOK', flat) and 'COURSE TITLE' in flat: table = 'books'; continue
        # A row with a course number starts a course; the rows under it, with that cell empty, are its other sections.
        found = code(cells[1]) if len(cells) > 1 else None
        if table == 'courses' and len(cells) >= 12:
            now = found or now
            if now and (found or not cells[1]) and any(cells[3:]): sections.setdefault(now, []).append(' '.join(cells[3:]).upper())
        elif table == 'books' and 4 <= len(cells) <= 6:
            now = found or now
            if now and cells[3]: books.setdefault(now, []).append((page, re.sub(r'\s+', ' ', cells[3])))
    # A course is running if any of its sections isn't cancelled. A section that says nothing but its number doesn't count.
    said = lambda s: re.search(r'[A-Z]{3}|\d', re.sub(r'\b[LPT]\d+[A-Z]?\b', '', s))
    on = [c for c in ours if any('CANCEL' not in s and said(s) for s in sections.get(c, [])) or (c in sections and not any('CANCEL' in s for s in sections[c]))]
    if not on: sys.exit('No timetable rows found. The layout may have changed, so this script needs a look.')
    listed = textwrap.wrap('[' + ', '.join(c.replace(' ', '~') for c in on) + ']', 118, initial_indent='    ', subsequent_indent='     ', break_on_hyphens=False)
    print(f'- id: {campus.lower()}-{year}-{sem}\n  campus: {campus}\n  year: {year}\n  sem: {sem}\n  url: {url}\n  courses:\n' + '\n'.join(listed).replace('~', ' '))
    print(f'\n# {len(sections)} courses in the PDF, {len(on)} of ours. Cancelled:', [c for c in ours if c in sections and c not in on] or 'none')
    print('\n# Textbooks\n' + '\n'.join(f'{c} p.{p}: {t}' for c in ours for p, t in books.get(c, [])))


if __name__ == '__main__':
    if len(sys.argv) != 6: sys.exit(__doc__)
    main(*sys.argv[1:])
