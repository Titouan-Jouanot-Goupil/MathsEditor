// What an AI's answer does to a proof. Used by the page, and by the server when the AI is linked, so
// that both always agree. `result` is what readAnswer (pasted) or readCall (linked) returned.
import { addStep, changeStatement, withChecks } from './proof.js';

export function apply(proof, kind, result) {
  if (kind === 'photo') return changeStatement(proof, result.statement);
  if (kind === 'next') return result.step ? addStep(proof, result.step, 'ai') : proof;
  if (kind === 'check') return withChecks(proof, result.checks, result.complete);
  if (kind === 'summary') return { ...proof, title: result.title, summary: result };
  return proof;                                          // a hint is shown, not kept
}
