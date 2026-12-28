// Each cover's drawing as a file of its own, for the books on the shelf.
import { BOOKS, FIGURES } from '../../figures';
export const getStaticPaths = () => Object.keys(BOOKS).map((id) => ({ params: { id } }));
export const GET = ({ params: { id } }: { params: { id: string } }) => {
  const f = FIGURES[id];
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">${f.draw(f.knob.at, BOOKS[id].inks)}</svg>`, { headers: { 'content-type': 'image/svg+xml' } });
};
