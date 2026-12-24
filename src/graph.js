// The personal graph: my theorems, and the ShareTools results they rest on.
/** The colours of ShareTools (its docs/DATA.md), computed the same way. */
export function colours(nodes) {
  const by = new Map(nodes.map((n) => [n.id, n]));
  const colour = new Map();
  const of = (id) => {
    if (colour.has(id)) return colour.get(id);
    const n = by.get(id);
    if (!n) return 'white';
    colour.set(id, 'white');                                   // ShareTools has no cycle; a broken copy must not loop
    const under = n.uses.map((u) => of(u.node));
    const c = n.evidence === 'conjecture' ? 'red' : n.evidence === 'conditional' || under.some((x) => x === 'red' || x === 'yellow') ? 'yellow'
      : n.evidence === 'machine' || under.includes('green') ? 'green' : 'white';
    colour.set(id, c);
    return c;
  };
  for (const n of nodes) of(n.id);
  return colour;
}

/** What to draw: my theorems on the right, everything they rest on in layers before them.
 *  A theorem of mine is never white: an AI checked it, not a person nor a proof assistant. */
export function personalGraph(mine, shared) {
  const by = new Map(shared.map((n) => [n.id, n]));
  const colour = colours(shared);
  const kept = new Map();
  const keep = (id) => {
    const n = by.get(id);
    if (!n || kept.has(id)) return;
    kept.set(id, { id, node: n, colour: colour.get(id), uses: n.uses.map((u) => u.node).filter((x) => by.has(x)) });
    kept.get(id).uses.forEach(keep);
  };
  for (const m of mine) m.uses.forEach((u) => keep(u.node));
  for (const m of mine) {
    const uses = m.uses.map((u) => u.node).filter((x) => by.has(x));
    kept.set(`my-${m.id}`, { id: `my-${m.id}`, mine: m, uses, colour: uses.some((x) => ['yellow', 'red'].includes(colour.get(x))) ? 'mine-conditional' : 'mine' });
  }
  const layer = new Map();
  const depth = (id) => {
    if (!layer.has(id)) { layer.set(id, 0); layer.set(id, Math.max(-1, ...kept.get(id).uses.map(depth)) + 1); }
    return layer.get(id);
  };
  const rows = [];
  for (const id of kept.keys()) { const d = depth(id); (rows[d] ??= []).push(id); }
  return { items: [...kept.values()].map((n) => ({ ...n, layer: layer.get(n.id), row: rows[layer.get(n.id)].indexOf(n.id) })), layers: rows.length, rows: Math.max(0, ...rows.map((r) => r.length)) };
}
