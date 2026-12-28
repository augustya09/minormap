import { toReq, type Minor } from './data';
import { BOOKS } from '../figures/books';
/** Everything the interactive tools need about a minor, in a compact serialisable form. */
export const toCard = (m: Minor) => ({ ...toReq(m), areas: m.areas, roles: m.careers.roles, ink: BOOKS[m.id].inks, shelf: BOOKS[m.id].at });
export type Card = ReturnType<typeof toCard>;
