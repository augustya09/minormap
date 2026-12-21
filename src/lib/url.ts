// All internal links are written root-relative ("/minors/finance/"). The artifact export rewrites them to
// relative file paths; client code reads <html data-root> and <html data-ix> to do the same at runtime.
export const href = (p: string) => (p.startsWith('/') ? p : `/${p}`);
