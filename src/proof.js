// A proof and its steps, as plain data: no page, no storage. A verdict belongs to the exact text it
// was given for: changing a step takes away its verdict and those of the steps after it.
export const VERDICTS = ['ok', 'gap', 'wrong'];

export const newProof = (id, now) => ({ id, title: '', statement: '', photo: null, steps: [], complete: false, summary: null, created: now, changed: now });

const forget = ({ verdict, hint, more, seen, ...step }) => step;
/** The proof with other steps; `from`: the first step whose verdict no longer holds. */
function withSteps(proof, steps, from) {
  return { ...proof, steps: steps.map((s, i) => (i < from ? s : forget(s))), complete: false, summary: null };
}

export const addStep = (proof, text, by) => withSteps(proof, [...proof.steps, { text: text.trim(), by }], proof.steps.length);
export const changeStep = (proof, i, text) => (proof.steps[i].text === text.trim() ? proof
  : withSteps(proof, proof.steps.map((s, k) => (k === i ? { ...s, text: text.trim(), by: 'me' } : s)), i));
export const removeStep = (proof, i) => withSteps(proof, proof.steps.filter((_, k) => k !== i), i);
export const changeStatement = (proof, statement) => (proof.statement === statement.trim() ? proof
  : withSteps({ ...proof, statement: statement.trim() }, proof.steps, 0));
export const changeTitle = (proof, title) => (proof.title === title.trim() ? proof : { ...proof, title: title.trim() });

/** What a checker's verdicts were given for: an answer about an older text is refused. */
export function stamp(proof) {
  let h = 2166136261;
  for (const c of JSON.stringify([proof.statement, proof.steps.map((s) => s.text)])) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
}

/** checks: [{ step (from 1), verdict, hint, more }]. The proof is complete only when every step is ok and the checker says so. */
export function withChecks(proof, checks, complete) {
  const steps = proof.steps.map((s, i) => {
    const c = checks.find((x) => x.step === i + 1);
    return c ? { ...forget(s), verdict: c.verdict, ...(c.verdict === 'ok' ? {} : { hint: c.hint, more: c.more, seen: 1 }) } : forget(s);
  });
  return { ...proof, steps, complete: Boolean(complete) && steps.length > 0 && steps.every((s) => s.verdict === 'ok') };
}
