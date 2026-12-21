// Small lists the community islands need: every minor's line, and every course with the minors it counts for.
import { loadAll } from './data';
export async function lite() {
  const { minors, courses, roles } = await loadAll();
  return {
    minors: minors.map((m) => ({ id: m.id, name: m.name, line: m.line, color: m.color })),
    courses: courses.map((c) => ({ code: c.code, title: c.title, minors: (roles.get(c.code) || []).map((r) => r.minor.id) })),
  };
}
