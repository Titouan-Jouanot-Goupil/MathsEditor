// Text with formulas: $...$ in the line, $$...$$ displayed. Everything else is plain text.
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** [{ text }, { tex, display }], in order. A lone $ is text; \$ is a dollar. */
export function parts(source) {
  const out = [];
  const text = (t) => { if (t) out.push({ text: t.replace(/\\\$/g, '$') }); };
  const formula = /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\$((?:\\.|[^$\\])+?)\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)/g;
  let at = 0;
  for (const m of String(source).matchAll(formula)) {
    text(source.slice(at, m.index));
    const display = m[1] ?? m[3];
    out.push({ tex: (display ?? m[2] ?? m[4]).trim(), display: display !== undefined });
    at = m.index + m[0].length;
  }
  text(String(source).slice(at));
  return out;
}

/** Safe HTML: the text is escaped, and KaTeX runs without the commands that could load or link anything. */
export function render(source, katex = globalThis.katex) {
  return parts(source).map((p) => (p.tex === undefined ? escapeHtml(p.text).replace(/\n/g, '<br>')
    : katex.renderToString(p.tex, { displayMode: p.display, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 500, maxSize: 20 }))).join('');
}
