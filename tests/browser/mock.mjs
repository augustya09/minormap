// Stands in for the database's API and the Claude API, so the browser tests need no accounts and touch no real data.
import http from 'node:http';
import { fixtures } from './fixtures.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let left = 200;

async function answer(res, body) {
  const last = JSON.stringify(body.messages.at(-1));
  if (last.includes('OVERLOAD')) {
    res.writeHead(400, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } }));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const ev = (type, data = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const text = (index, t) => { ev('content_block_start', { index, content_block: { type: 'text', text: '' } }); ev('content_block_delta', { index, delta: { type: 'text_delta', text: t } }); ev('content_block_stop', { index }); };
  ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } });
  await wait(100);
  text(0, 'The handbook lists these core courses:\n\n- ');
  ev('content_block_start', { index: 1, content_block: { type: 'text', text: '', citations: [] } });
  ev('content_block_delta', { index: 1, delta: { type: 'citations_delta', citation: { type: 'content_block_location', cited_text: '[Page 13]\nData Science minor core...', document_index: 0, document_title: 'Minors handbook', start_block_index: 12, end_block_index: 13, file_id: null } } });
  ev('content_block_delta', { index: 1, delta: { type: 'text_delta', text: '**CS F320** Foundations of Data Science' } });
  ev('content_block_stop', { index: 1 });
  ev('message_delta', { delta: { stop_reason: last.includes('REFUSE') ? 'refusal' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 40 } });
  ev('message_stop');
  res.end();
}

export const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const json = (v, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v ?? null)); };
    const fn = req.url.match(/^\/rpc\/([a-z_]+)$/)?.[1];
    if (fn) {
      const args = raw ? JSON.parse(raw) : {};
      const signedIn = /\bmm=good\b/.test(req.headers.cookie || '') || req.headers.authorization === 'Bearer good.yes';
      if (!signedIn && fn === 'me') return json(null);
      if (!signedIn && fn.startsWith('ai_')) return json({ message: 'MM_AUTH: please sign in' }, 401);
      if (fn === 'ai_take_quota') return json({ left: --left });
      if (fn === 'ai_refund') return json({ left: ++left });
      return json(fixtures[fn]?.(args, true));
    }
    if (req.url === '/auth/status') return json({ google: true });
    if (req.url === '/auth/signout') return json({ ok: true });
    if (req.url.startsWith('/v1/messages')) return answer(res, JSON.parse(raw));
    json({}, 404);
  });
});
