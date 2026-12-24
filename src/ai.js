// The exchange with the user's own AI: a text to copy to it, and its answer to paste back.
// The answer is lines starting with "@@", not JSON: LaTeX is full of backslashes, which JSON breaks.
import { stamp, VERDICTS } from './proof.js';

const LANGUAGE = { fr: 'French', en: 'English' };
const FORMAT = `Put your whole answer in ONE code block, in exactly the format below, with nothing after it. Lines that start with "@@" are read by a program: keep them exactly. Write formulas in LaTeX between $...$ (or $$...$$).`;

const numbered = (proof) => (proof.steps.length ? proof.steps.map((s, i) => `Step ${i + 1} (${s.by === 'ai' ? 'AI' : 'student'}):\n${s.text}`).join('\n\n') : '(no step yet)');
const whole = (proof) => `STATEMENT TO PROVE\n${proof.statement}\n\nPROOF SO FAR\n${numbered(proof)}`;

const ASKS = {
  photo: () => `Read the statement in the photo I attach, and copy it faithfully. Do not solve it. If a sign cannot be read, write [?] there.

@@ statement
(the statement)
@@ end`,
  next: (proof) => `You and I are proving a statement together, one step each. Give the NEXT step only: one idea, fully justified, that follows from the steps already there. Say which known result you use. If an earlier step is wrong, do not build on it: say so with "@@ remark" and give no step. Do not finish the whole proof unless only one step is left.

${whole(proof)}

@@ remark
(one or two sentences for me: the idea behind this step, or what is wrong; optional)
@@ step
(the step)
@@ end`,
  hint: (proof) => `I am proving a statement and I am stuck. Help me find the next step MYSELF: never give the step, nor the end of the proof. First a short question or observation that points the right way, then a clearer clue for when the first is not enough.

${whole(proof)}

@@ hint
(the first, light one)
@@ more
(the clearer one, still not the step)
@@ end`,
  check: (proof) => `You are a strict and independent proof checker. Check every step of the proof below. Assume nothing the author does not justify: look for missing hypotheses, a wrong domain, a division by zero, an exchange of limits without a reason, a circular argument, a case left out. A step is
- ok: true, and justified by what comes before or by a standard result that is named or obvious at this level;
- gap: maybe true, but the reason is missing or incomplete;
- wrong: false, or it does not follow.
For a gap or a wrong step, give hints only. NEVER give the correction: the student must find it. "complete yes" only when all steps are ok AND together they prove the whole statement.

${whole(proof)}

Answer with one "@@ check" line for each of the ${proof.steps.length} steps, in order:

@@ proof ${stamp(proof)}
@@ check 1 ok
@@ check 2 gap
@@ hint
(where to look)
@@ more
(a clearer clue, without the correction)
@@ complete no
@@ end`,
  summary: (proof, { results, tools }) => `The proof below was checked. Write what is worth remembering from it.

${whole(proof)}

Known results, as "id: name" (use only these ids after "@@ use"):
${results.map((r) => `${r.id}: ${r.title.en}`).join('\n')}

Known tools and tricks:
${tools.map((t) => `${t.id}: ${t.name.en}`).join('\n')}

For each known result the proof really rests on, one "@@ use" line with its id, then the ids of the tools used with it, then one sentence saying what it brings. A trick that is not in the list goes in "@@ trick".

@@ title
(a short name for this theorem)
@@ use the-result-id tool-id, other-tool-id
(what it brings)
@@ trick
(a trick not in the list; repeat the block for each one)
@@ intuition
(why the proof works, in a few sentences, with no formula if possible)
@@ feedback
(what the student did well, and one thing to work on)
@@ end`,
};
export const KINDS = Object.keys(ASKS);

export function ask(kind, proof, { lang, results = [], tools = [] }) {
  return `${ASKS[kind](proof, { results, tools })}\n\nThe sentences you write must be in ${LANGUAGE[lang]}. ${FORMAT}`;
}

/** [{ name, rest, body }] from an answer, whatever surrounds it. */
export function blocks(answer) {
  const out = [];
  for (const line of String(answer).replace(/\r/g, '').split('\n')) {
    const m = /^\s*@@\s*([a-z]+)\b[ \t]*(.*)$/i.exec(line);
    if (m) {
      if (m[1].toLowerCase() === 'end') break;
      out.push({ name: m[1].toLowerCase(), rest: m[2].trim(), body: [] });
    } else if (out.length && !/^\s*```/.test(line)) out.at(-1).body.push(line);
  }
  return out.map((b) => ({ ...b, body: b.body.join('\n').trim() }));
}

export class BadAnswer extends Error { constructor(code) { super(code); this.code = code; } }

/** What an answer to `kind` says. Throws BadAnswer('format' | 'old' | 'missing'), for the page to explain. */
export function readAnswer(kind, answer, proof, { results = [], tools = [] } = {}) {
  const all = blocks(answer);
  const first = (name) => all.find((b) => b.name === name)?.body ?? '';
  const need = (value) => { if (!value) throw new BadAnswer('format'); return value; };
  if (!all.length) throw new BadAnswer('format');
  if (kind === 'photo') return { statement: need(first('statement')) };
  if (kind === 'next') { const r = { step: first('step'), remark: first('remark') }; need(r.step || r.remark); return r; }
  if (kind === 'hint') return { hint: need(first('hint')), more: first('more') };
  if (kind === 'check') {
    if (need(all.find((b) => b.name === 'proof')).rest !== stamp(proof)) throw new BadAnswer('old');
    const checks = [];
    for (const b of all) {
      if (b.name === 'check') {
        const m = /^(\d+)\s+([a-z]+)/i.exec(b.rest);
        const verdict = m?.[2].toLowerCase();
        if (!m || !VERDICTS.includes(verdict)) throw new BadAnswer('format');
        checks.push({ step: Number(m[1]), verdict, hint: '', more: '' });
      } else if (checks.length && (b.name === 'hint' || b.name === 'more')) checks.at(-1)[b.name] = b.body;
    }
    if (proof.steps.some((_, i) => checks.filter((c) => c.step === i + 1).length !== 1) || checks.length !== proof.steps.length) throw new BadAnswer('missing');
    return { checks, complete: /^yes\b/i.test(all.find((b) => b.name === 'complete')?.rest ?? '') };
  }
  const known = new Set(results.map((r) => r.id));
  const trick = new Set(tools.map((t) => t.id));
  const uses = [];
  for (const b of all.filter((x) => x.name === 'use')) {
    const [node, ...ids] = b.rest.split(/[\s,]+/).filter(Boolean);
    if (known.has(node) && !uses.some((u) => u.node === node)) uses.push({ node, tools: ids.filter((t) => trick.has(t)), how: b.body });      // an invented id is left out
  }
  return { title: need(first('title')), uses, tricks: all.filter((b) => b.name === 'trick' && b.body).map((b) => b.body), intuition: first('intuition'), feedback: first('feedback') };
}
