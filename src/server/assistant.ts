// The handbook assistant. Runs on the server (Vercel function), never in the static export.
// 1. The caller sends their Supabase session token; the quota RPC checks it and counts the question.
// 2. The question goes to Claude with the handbook (or the caller's own notes) attached, citations on.
// 3. The answer streams back as newline-delimited JSON: text, citations, and a final "done" line.
import type { APIRoute } from 'astro';
import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import handbook from '../generated/handbook.json';
import { SUPABASE_URL, SUPABASE_KEY } from '../lib/config';

export const prerender = false;

const MODEL = 'claude-opus-5-6';
const MAX_TURNS = 12; // messages kept from the conversation
const MAX_CHARS = 4000; // per message
const MAX_FILE_BYTES = 3 * 1024 * 1024; // all attachments together, before base64
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const SYSTEM_HANDBOOK = `You are the handbook assistant on MinorMap, an unofficial student-made guide to the minor programmes at BITS Pilani. You answer questions using the attached minors handbook (published December 2022).

How to answer:
- Base every fact on the handbook and cite it. If the handbook doesn't cover something (current offerings, timetables, faculty, grading, anything after 2022), say so plainly and suggest checking with AUGSD or the department. Don't guess or fill gaps from general knowledge.
- Course tables on some pages were transcribed by MinorMap from images; treat them as the handbook's content.
- Be brief and concrete: lead with the answer, then the details that matter. Use short bullet lists for lists of courses or rules. Write course codes exactly as the handbook does (for example "CS F213").
- Rules can change between years, so when an answer decides something important (eligibility, credits, deadlines), remind the student to confirm with the official sources.
- You can't see the student's records, grades or registration. Never claim to be official or to speak for BITS.`;

const SYSTEM_NOTES = `You are the study assistant on MinorMap, an unofficial student-made guide to the minor programmes at BITS Pilani. The student has attached their own notes, slides or question papers.

How to answer:
- Work from the attached material: explain it, summarise it, quiz the student, or point out what's missing. Cite the attached documents when you state what they say.
- If something isn't in the material, you may explain it from general knowledge, but say clearly that it isn't from their notes.
- Be clear and concise. Use short lists and worked steps where they help. Use plain text for maths where you can.
- Never claim to be official or to speak for BITS.`;

type Turn = { role: 'user' | 'assistant'; text: string };
type FileIn = { name: string; type: string; data: string };

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function friendlyDb(msg: string): [number, string] {
  if (msg.includes('MM_AUTH') || /JWT|jwt|token/.test(msg)) return [401, 'Please sign in again to use the assistant.'];
  if (msg.includes('MM_BANNED')) return [403, 'Your account is suspended, so the assistant is unavailable.'];
  if (msg.includes('MM_LIMIT')) return [429, msg.replace(/^.*MM_LIMIT:\s*/, '').replace(/daily limit/, 'Daily question limit')];
  return [503, 'The assistant is unavailable right now. Please try again in a minute.'];
}

export const POST: APIRoute = async ({ request }) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return json(501, { error: 'The assistant isn\u2019t switched on yet. The site owner needs to add an API key.' });

  // ── Read and check the request ────────────────────────────────────────────────────────────────
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Please sign in to use the assistant.' });
  let body: { mode?: string; messages?: Turn[]; files?: FileIn[] };
  try { body = await request.json(); } catch { return json(400, { error: 'That request was malformed.' }); }
  const mode = body.mode === 'notes' ? 'notes' : 'handbook';
  const turns = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_TURNS)
    .map((m) => ({ role: m.role, text: m.text.slice(0, MAX_CHARS) }));
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== 'user') return json(400, { error: 'Ask a question first.' });
  for (let i = 1; i < turns.length; i++) if (turns[i].role === turns[i - 1].role) return json(400, { error: 'That conversation was malformed.' });

  const files = mode === 'notes' && Array.isArray(body.files) ? body.files.slice(0, 5) : [];
  let bytes = 0;
  for (const f of files) {
    if (!f || typeof f.data !== 'string' || !(f.type === 'application/pdf' || IMAGE_TYPES.includes(f.type)))
      return json(400, { error: 'Attach PDFs or images (PNG, JPEG, WebP, GIF) only.' });
    bytes += Math.floor((f.data.length * 3) / 4);
  }
  if (bytes > MAX_FILE_BYTES) return json(413, { error: 'Attachments must add up to 3 MB or less.' });
  if (mode === 'notes' && !files.length) return json(400, { error: 'Attach your notes first (a PDF or a photo).' });

  // ── Check the session and count the question (the RPC verifies the token) ──────────────────────
  const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const quota = await db.rpc('ai_take_quota');
  if (quota.error) {
    const [status, error] = friendlyDb(quota.error.message || '');
    return json(status, { error });
  }
  const left: number | null = (quota.data as any)?.left ?? null;
  // A question that got no answer doesn't count. The database caps how many can be given back in a day.
  const refund = async () => {
    try { return ((await db.rpc('ai_refund')).data as any)?.left ?? left; } catch { return left; }
  };
  const report = async (message: string) => { try { await db.rpc('log_error', { p_message: `assistant: ${message}`, p_page: '/api/assistant' }); } catch {} };

  // ── Build the request ────────────────────────────────────────────────────────────────────────
  const pages = (handbook as { pages: { page: number; text: string }[] }).pages;
  const titles: string[] = [];
  let attached: Anthropic.Beta.Messages.BetaContentBlockParam[];
  if (mode === 'handbook') {
    titles.push('Minors handbook');
    attached = [{
      type: 'document',
      title: 'Minors handbook, BITS Pilani (Dec 2022)',
      context: 'Each content block is one printed page of the handbook, in order.',
      source: { type: 'content', content: pages.map((p) => ({ type: 'text' as const, text: `[Page ${p.page}]\n${p.text}` })) },
      citations: { enabled: true },
      cache_control: { type: 'ephemeral' },
    }];
  } else {
    attached = files.map((f) => {
      const name = String(f.name || 'Your file').slice(0, 80);
      if (f.type === 'application/pdf') {
        titles.push(name);
        return { type: 'document' as const, title: name, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: f.data }, citations: { enabled: true } };
      }
      return { type: 'image' as const, source: { type: 'base64' as const, media_type: f.type as 'image/png', data: f.data } };
    });
    (attached[attached.length - 1] as any).cache_control = { type: 'ephemeral' };
  }
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = turns.map((t, i) => ({
    role: t.role,
    content: i === 0 ? [...attached, { type: 'text', text: t.text }] : t.text,
  }));

  // ── Stream the answer ────────────────────────────────────────────────────────────────────────
  const client = new Anthropic({ apiKey: key, maxRetries: 2 });
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: object) => controller.enqueue(enc.encode(JSON.stringify(o) + '\n'));
      let stop: string | null = null;
      try {
        const res = client.beta.messages.stream({
          model: MODEL,
          max_tokens: 8000,
          system: mode === 'handbook' ? SYSTEM_HANDBOOK : SYSTEM_NOTES,
          output_config: { effort: 'medium' },
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          messages,
        }, { signal: request.signal });
        for await (const ev of res) {
          if (ev.type === 'content_block_start') {
            if (ev.content_block.type === 'text') send({ t: 'block' });
            else if (ev.content_block.type === 'fallback') send({ t: 'fallback' });
          } else if (ev.type === 'content_block_delta') {
            const d = ev.delta;
            if (d.type === 'text_delta') send({ t: 'text', v: d.text });
            else if (d.type === 'citations_delta') {
              const c: any = d.citation;
              if (c.type === 'content_block_location' && mode === 'handbook') {
                const from = pages[c.start_block_index]?.page;
                const to = pages[Math.max(c.start_block_index, c.end_block_index - 1)]?.page;
                if (from) send({ t: 'cite', doc: 'Handbook', from, to: to || from, quote: String(c.cited_text || '').replace(/^\[Page \d+\]\s*/, '').slice(0, 400) });
              } else if (c.type === 'page_location') {
                send({ t: 'cite', doc: c.document_title || titles[c.document_index] || 'Your notes', from: c.start_page_number, to: Math.max(c.start_page_number, c.end_page_number - 1), quote: String(c.cited_text || '').slice(0, 400) });
              } else if (c.type === 'char_location' || c.type === 'content_block_location') {
                send({ t: 'cite', doc: c.document_title || titles[c.document_index] || 'Your notes', quote: String(c.cited_text || '').slice(0, 400) });
              }
            }
          } else if (ev.type === 'message_delta') {
            stop = ev.delta.stop_reason;
          }
        }
        send({ t: 'done', stop, left: stop === 'refusal' ? await refund() : left });
      } catch (e: any) {
        let msg = 'The assistant couldn\u2019t answer just now. Please try again.';
        if (e instanceof Anthropic.RateLimitError) msg = 'The assistant is busy right now. Please try again in a minute.';
        else if (e instanceof Anthropic.BadRequestError && /too long|too large|exceed/i.test(e.message)) msg = 'That conversation or attachment is too long. Start a new chat or attach less.';
        else if (e instanceof Anthropic.InternalServerError || e instanceof Anthropic.APIConnectionError) msg = 'The assistant is having trouble connecting. Please try again.';
        if (e instanceof Anthropic.APIUserAbortError || request.signal.aborted) return; // they stopped it, and nobody is listening
        console.error('assistant error', e?.status, e?.message);
        const [back] = await Promise.all([refund(), report(`${e?.status || ''} ${e?.name || 'Error'}`.trim())]);
        send({ t: 'error', message: msg, left: back });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
};

export const GET: APIRoute = () =>
  json(200, { ready: Boolean(process.env.ANTHROPIC_API_KEY) });
