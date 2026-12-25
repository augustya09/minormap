// Reading the database from the server, as a visitor who isn't signed in.
import { SUPABASE_KEY, SUPABASE_URL } from './config';

export async function publicRpc<T>(fn: string, args: Record<string, unknown> = {}, ms = 4000): Promise<T> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST', signal: AbortSignal.timeout(ms),
    headers: { 'content-type': 'application/json', apikey: SUPABASE_KEY },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status}`);
  return r.json() as Promise<T>;
}
