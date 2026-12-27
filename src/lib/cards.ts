import { toReq, type Minor } from './data';
/** Everything the interactive tools need about a minor, in a compact serialisable form. */
export const toCard = (m: Minor) => ({ ...toReq(m), areas: m.areas, roles: m.careers.roles });
export type Card = ReturnType<typeof toCard>;
