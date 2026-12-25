// Counts script errors in the database so they can be fixed. Sends the message and the page's path, and nothing
// about the visitor: no account, no query string.
import { LIVE } from './config';

const NOISE = /ResizeObserver|Transition was |Script error|extension:\/\/|Load failed|Failed to fetch|NetworkError|AbortError|dynamically imported module/i;
let sent = 0;
export function logError(message: string) {
  if (!LIVE || !message || NOISE.test(message) || sent >= 3 || typeof fetch === 'undefined') return;
  sent++;
  try {
    fetch('/api/rpc/log_error', {
      method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ p_message: message.slice(0, 300), p_page: location.pathname }),
    }).catch(() => {});
  } catch {}
}
