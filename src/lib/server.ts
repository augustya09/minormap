// Calling the database from the website's own server functions. Browsers use /api/rpc/ instead, which the site passes on.
const API: string = import.meta.env.MM_API_URL;

/** The visitor's session, taken from their cookies, in the form the API takes from this server. */
export function sessionOf(request: Request): string | null {
  const c = request.headers.get('cookie') || '';
  const get = (name: string) => c.match(new RegExp(`(?:^|;\\s*)${name}=([\\w-]+)`))?.[1];
  const [a, b] = [get('__Host-mm') || get('mm'), get('mm-in')];
  return a && b ? `Bearer ${a}.${b}` : null;
}

/** Without `session` the question is asked as a visitor. Throws the API's message, or the status if it had none. */
export async function serverRpc<T>(fn: string, args: Record<string, unknown> = {}, { session, ms = 4000 }: { session?: string | null; ms?: number } = {}): Promise<T> {
  const r = await fetch(`${API}/rpc/${fn}`, {
    method: 'POST', signal: AbortSignal.timeout(ms),
    headers: { 'content-type': 'application/json', ...(session ? { authorization: session } : {}) },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.message || `${fn}: ${r.status}`);
  return r.json() as Promise<T>;
}
