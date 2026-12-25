// Turns a PDF, photo or text file into text, inside the browser. PDFs with real text are read directly; scanned pages
// and photos go through text recognition. The files it needs come from this site, and the paper never leaves the device.
import { LIVE } from './config';

export type Progress = (msg: string) => void;
export type Read = { text: string; note?: string };
const MAX_SCANS = 25;
const MAX_MB = 40;

type Ocr = { recognize: (img: unknown) => Promise<{ data: { text: string } }>; terminate: () => Promise<unknown> };
let ocr: Promise<Ocr> | null = null;
const getOcr = () => (ocr ??= (async () => {
  const { createWorker } = await import('tesseract.js');
  return (await createWorker('eng', 1, { workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr', workerBlobURL: false, cacheMethod: 'none' })) as unknown as Ocr;
})().catch((e) => { ocr = null; throw e; }));
/** Frees the memory text recognition uses. */
export async function closeOcr() { const w = ocr; ocr = null; try { await (await w)?.terminate(); } catch {} }

const stopped = (s?: AbortSignal) => { if (s?.aborted) throw new DOMException('Stopped', 'AbortError'); };

async function fromPdf(file: File, say: Progress, signal?: AbortSignal): Promise<Read> {
  const [pdfjs, { default: workerSrc }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.min.mjs') as unknown as Promise<typeof import('pdfjs-dist')>,
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url') as Promise<{ default: string }>,
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), ...(LIVE ? { wasmUrl: '/ocr/pdf/' } : {}) });
  let doc;
  try { doc = await task.promise; } catch (e: any) {
    throw new Error(e?.name === 'PasswordException' ? 'This PDF has a password. Save a copy without one and add that.' : "This file couldn't be opened as a PDF.");
  }
  const out: string[] = [];
  let scans = 0, skipped = 0;
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      stopped(signal);
      say(`Reading page ${i} of ${doc.numPages}`);
      const page = await doc.getPage(i);
      const { items } = await page.getTextContent();
      let text = items.map((x: any) => ('str' in x ? x.str + (x.hasEOL ? '\n' : ' ') : '')).join('').trim();
      if (text.replace(/\s/g, '').length < 60) {
        // Hardly any text: a scan.
        if (!LIVE || scans >= MAX_SCANS) skipped++;
        else {
          scans++;
          say(`Page ${i} of ${doc.numPages} is a scan. Recognising the text, which takes a few seconds a page`);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: Math.min(3, 1800 / base.width) });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
          await page.render({ canvas, viewport } as any).promise;
          const w = await getOcr();
          stopped(signal);
          text = (await w.recognize(canvas)).data.text;
          canvas.width = canvas.height = 0;
        }
      }
      page.cleanup();
      out.push(text);
    }
  } finally { task.destroy(); }
  const note = skipped
    ? LIVE ? `The first ${MAX_SCANS} scanned pages were read, and ${skipped} skipped.` : `${skipped} scanned page${skipped > 1 ? 's' : ''} skipped. The live website can read scans.`
    : scans ? 'Read from a scan, so check the text for mistakes.' : undefined;
  return { text: out.join('\n\n'), note };
}

export async function readPaper(file: File, say: Progress, signal?: AbortSignal): Promise<Read> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`This file is over ${MAX_MB} MB. Split it and add the parts.`);
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const image = /^image\/(png|jpe?g|webp|bmp)$/.test(file.type);
  if (pdf) return fromPdf(file, say, signal);
  if (image) {
    if (!LIVE) throw new Error('Photos can only be read on the live website.');
    say('Recognising the text in this photo');
    const w = await getOcr();
    stopped(signal);
    return { text: (await w.recognize(file)).data.text, note: 'Read from a photo, so check the text for mistakes.' };
  }
  if (file.type.startsWith('text/') || /\.(txt|md|tex)$/i.test(file.name)) return { text: await file.text() };
  throw new Error('Add a PDF, a photo (JPG or PNG) or a text file.');
}
