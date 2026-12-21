import { toReq, type Minor } from './data';
/** Everything the interactive tools need about a minor, in a compact serialisable form. */
export const toCard = (m: Minor) => ({
  ...toReq(m), pitch: m.pitch, areas: m.areas, careers: m.careers, forWho: m.forWho, skip: m.skip,
  restrictions: m.restrictions.map((r) => r.text), unclear: m.discrepancies.length, page: m.pages.table,
});
export type Card = ReturnType<typeof toCard>;
