// The tools a linked AI gets (MCP), and the reading of its calls. The rules are those of ai.js: the
// next step only, hints and never the correction, a verdict on the exact text that was read.
import { BadAnswer } from './ai.js';
import { stamp, VERDICTS } from './proof.js';

const text = (description, max = 8000) => ({ type: 'string', maxLength: max, description });
const object = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const MATHS = 'Formulas in LaTeX between $...$ (or $$...$$).';

export const INSTRUCTIONS = `MathsEditor is a page where a person proves a theorem with you. It is open in front of them: what your tools do appears there at once. Always call read_proof first, and again whenever the person may have changed something. Write in the language read_proof gives. ${MATHS} You and the person take turns: never finish the proof alone, and never give a correction: the person must find it. Do not repeat in the chat what you wrote on the page: one short sentence is enough. When the person asks you to stay with them, or to wait for their requests, call wait_for_request: it gives you what they click on the page. Answer with the tool it names, then call wait_for_request again, and go on like that until it tells you to stop.`;

const tool = (kind, name, title, description, inputSchema = object({}), readOnly = false) => ({ kind, name, title, description, inputSchema,
  annotations: { title, readOnlyHint: readOnly, destructiveHint: false, idempotentHint: readOnly, openWorldHint: false } });

export const TOOLS = [
  tool('read', 'read_proof', 'Read the proof', 'The statement and the steps as they are on the page now, the verdicts, and the stamp check_proof needs.', undefined, true),
  tool('image', 'read_photo', 'See the photo of the statement', 'The photo the person added. Copy the statement from it with write_statement; do not solve it.', undefined, true),
  tool('results', 'find_results', 'Search known results', 'Known results of ShareTools (id, name, statement) whose name or statement holds these words, and every known tool or trick. Use their ids in write_summary.', object({ words: text('a few words, in French or English; empty for all the names', 200) }), true),
  tool('wait', 'wait_for_request', 'Wait for the person’s next request', 'Waits until the person clicks a button on the page (a hint, the next step, a check...) and returns what they want, with the proof as it is now: no need to call read_proof first. Nothing after a few minutes: call it again at once, without writing in the chat.', undefined, true),
  tool('photo', 'write_statement', 'Write the statement', `Copies the statement read in the photo, faithfully; [?] for a sign that cannot be read. Only while the proof has no step. ${MATHS}`, object({ statement: text('the statement') })),
  tool('next', 'add_step', 'Add the next step', `Adds ONE step, your turn: one idea, fully justified, that follows from the steps already there; name the known result it uses. If an earlier step is wrong, do not build on it: use check_proof. ${MATHS}`, object({ step: text('the step'), remark: text('one or two sentences on the idea; optional', 2000) }, ['step'])),
  tool('hint', 'give_hint', 'Give a hint', 'When the person is stuck. Shows a light question or observation; the clearer clue stays closed until they ask. Never the step itself, on the page or in the chat.', object({ hint: text('the light one', 2000), clearer: text('the clearer one, still not the step', 2000) })),
  tool('check', 'check_proof', 'Check every step', 'A strict check. Judge EVERY step: ok (true and justified), gap (the reason is missing) or wrong (false, or does not follow). Look for missing hypotheses, a wrong domain, a division by zero, an exchange of limits, a circular argument, a case left out. For a gap or a wrong step give hints, NEVER the correction. complete: true only when all steps are ok and together prove the whole statement. Best done in a new conversation: tell the person so if you wrote steps yourself in this one.',
    object({ stamp: text('the stamp read_proof gave', 20), steps: { type: 'array', maxItems: 200, items: object({ number: { type: 'integer', minimum: 1 }, verdict: { type: 'string', enum: VERDICTS }, hint: text('where to look; for gap and wrong', 2000), clearer: text('a clearer clue, without the correction', 2000) }, ['number', 'verdict']) }, complete: { type: 'boolean' } })),
  tool('summary', 'write_summary', 'Sum up the complete proof', 'Only when read_proof says the proof is complete: what is worth remembering.',
    object({ title: text('a short name for the theorem', 200), uses: { type: 'array', maxItems: 30, description: 'the known results the proof really rests on', items: object({ result: text('its id, from find_results', 80), tools: { type: 'array', maxItems: 10, items: text('the id of a tool used with it', 80) }, how: text('what it brings, in one sentence', 1000) }, ['result', 'how']) }, tricks: { type: 'array', maxItems: 10, items: text('a trick that is not a known tool', 1000) }, intuition: text('why the proof works, without formulas if possible', 3000), feedback: text('what the person did well, and one thing to work on', 3000) }, ['title', 'uses', 'intuition', 'feedback'])),
];

/** What a linked AI is told when the person clicks a button. */
export const REQUESTS = {
  photo: 'Call read_photo, then write_statement.',
  next: 'Call add_step with the next step only.',
  hint: 'Call give_hint. Never the step itself.',
  check: 'Call check_proof. Judge every step as strictly as if somebody else had written it, yours too.',
  summary: 'Call find_results if you need the ids, then write_summary.',
};

/** LaTeX whose backslash was lost in JSON: "\frac" read as a form feed and "rac". */
const repair = (s) => s.replace(/\f/g, '\\f').replace(/\x08/g, '\\b').replace(/\t(?=(heta|imes|ext|o\b|an|au|frac|riangle|ilde))/g, '\\t').replace(/\r(?=(ight|ho|m\b|floor|ceil|angle))/g, '\\r');

/** What a call says, in the form of readAnswer. Throws BadAnswer: 'format', 'old', 'missing', 'steps', 'incomplete'. */
export function readCall(kind, input, proof, { results = [], tools = [] } = {}) {
  const args = input && typeof input === 'object' ? input : {};
  const read = (value, max = 8000) => (typeof value === 'string' ? repair(value).trim().slice(0, max) : '');
  const need = (value) => { if (!value) throw new BadAnswer('format'); return value; };
  const list = (value) => (Array.isArray(value) ? value : []);
  if (kind === 'photo') { if (proof.steps.length) throw new BadAnswer('steps'); return { statement: need(read(args.statement)) }; }
  if (kind === 'next') return { step: need(read(args.step)), remark: read(args.remark, 2000) };
  if (kind === 'hint') return { hint: need(read(args.hint, 2000)), more: read(args.clearer, 2000) };
  if (kind === 'check') {
    if (args.stamp !== stamp(proof)) throw new BadAnswer('old');
    const checks = list(args.steps).map((s) => {
      if (!Number.isInteger(s?.number) || !VERDICTS.includes(s.verdict)) throw new BadAnswer('format');
      return { step: s.number, verdict: s.verdict, hint: read(s.hint, 2000), more: read(s.clearer, 2000) };
    });
    if (checks.length !== proof.steps.length || proof.steps.some((_, i) => checks.filter((c) => c.step === i + 1).length !== 1)) throw new BadAnswer('missing');
    return { checks, complete: args.complete === true };
  }
  if (!proof.complete) throw new BadAnswer('incomplete');
  const known = new Set(results.map((r) => r.id));
  const trick = new Set(tools.map((t) => t.id));
  const uses = [];
  for (const u of list(args.uses).slice(0, 30)) {
    if (known.has(u?.result) && !uses.some((x) => x.node === u.result)) uses.push({ node: u.result, tools: list(u.tools).filter((t) => trick.has(t)), how: read(u.how, 1000) });
  }
  return { title: need(read(args.title, 200)), uses, tricks: list(args.tricks).map((x) => read(x, 1000)).filter(Boolean).slice(0, 10), intuition: read(args.intuition, 3000), feedback: read(args.feedback, 3000) };
}
