// The file a user saves and opens again, on this machine or another. What comes in is checked field by
// field: it may come from someone else.
import { VERDICTS } from './proof.js';

const MAX = 50_000;
const text = (x) => (typeof x === 'string' ? x.slice(0, MAX) : '');
const list = (x) => (Array.isArray(x) ? x.slice(0, 2000) : []);
const ID = /^[a-z0-9-]{1,60}$/;
const photo = (x) => (typeof x === 'string' && x.length < 8e6 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(x) ? x : null);

const summary = (s) => (s && typeof s === 'object' ? { title: text(s.title), intuition: text(s.intuition), feedback: text(s.feedback), tricks: list(s.tricks).map(text).filter(Boolean),
  uses: list(s.uses).filter((u) => ID.test(u?.node)).map((u) => ({ node: u.node, tools: list(u.tools).filter((t) => ID.test(t)), how: text(u.how) })) } : null);
const step = (s) => ({ text: text(s?.text), by: s?.by === 'ai' ? 'ai' : 'me',
  ...(VERDICTS.includes(s?.verdict) ? { verdict: s.verdict, ...(s.verdict === 'ok' ? {} : { hint: text(s.hint), more: text(s.more), seen: s.seen === 2 ? 2 : 1 }) } : {}) });

export const toFile = (proofs, theorems) => JSON.stringify({ app: 'maths-editor', version: 1, proofs, theorems });
export function fromFile(content) {
  let data;
  try { data = JSON.parse(content); } catch { return null; }
  if (data?.app !== 'maths-editor' || data.version !== 1) return null;
  const date = (x) => (Number.isFinite(x) ? x : 0);
  const good = (x) => ID.test(x?.id);
  return {
    proofs: list(data.proofs).filter(good).map((p) => {
      const steps = list(p.steps).map(step).filter((s) => s.text);
      return { id: p.id, title: text(p.title), statement: text(p.statement), photo: photo(p.photo), steps,
        complete: p.complete === true && steps.length > 0 && steps.every((s) => s.verdict === 'ok'), summary: summary(p.summary), created: date(p.created), changed: date(p.changed) };
    }),
    theorems: list(data.theorems).filter(good).map((t) => ({ id: t.id, statement: text(t.statement), saved: date(t.saved), ...summary(t) })),
  };
}
