const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const urlset = (base: URL, rows: { path: string; date?: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows
    .map((r) => `<url><loc>${esc(new URL(r.path, base).href)}</loc>${r.date ? `<lastmod>${r.date}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
