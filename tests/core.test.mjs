import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import katex from 'katex';
import { ask, blocks, KINDS, readAnswer } from '../src/ai.js';
import { fromFile, toFile } from '../src/backup.js';
import { colours, personalGraph } from '../src/graph.js';
import { addStep, changeStatement, changeStep, changeTitle, newProof, removeStep, stamp, withChecks } from '../src/proof.js';
import { parts, render } from '../src/text.js';
import { TEXTS } from '../src/texts.js';

const shared = JSON.parse(await readFile('data/sharetools.json', 'utf8'));
const start = () => addStep(addStep(changeStatement(newProof('p1', 1), 'If $x>0$ then $\\frac1x>0$.'), 'Suppose $\\frac1x\\le0$.', 'me'), 'Multiply by $x$: $1\\le0$.', 'ai');
const checked = (p) => withChecks(p, p.steps.map((_, i) => ({ step: i + 1, verdict: 'ok' })), true);

test('text: formulas apart, the rest escaped', () => {
  assert.deepEqual(parts('a $x$ b $$y$$ \\$5'), [{ text: 'a ' }, { tex: 'x', display: false }, { text: ' b ' }, { tex: 'y', display: true }, { text: ' $5' }]);
  assert.deepEqual(parts('\\(x\\) \\[y\\]').filter((p) => p.tex).map((p) => p.display), [false, true]);
  assert.deepEqual(parts('5$ only'), [{ text: '5$ only' }]);
  const html = render('<img src=x onerror=alert(1)> $\\href{javascript:alert(1)}{x}$ $\\frac$ $x^2$', katex);
  assert.doesNotMatch(html, /<img|href="javascript/);
  assert.match(html, /class="katex"/);
});

test('changing a step takes away its verdict and those after it', () => {
  const p = checked(start());
  assert.equal(p.complete, true);
  const q = changeStep(p, 1, 'Other.');
  assert.deepEqual([q.steps.map((s) => s.verdict), q.complete, q.steps[1].by], [['ok', undefined], false, 'me']);
  assert.equal(changeStep(p, 0, p.steps[0].text), p, 'the same text changes nothing');
  assert.deepEqual(removeStep(p, 0).steps.map((s) => s.verdict), [undefined]);
  assert.deepEqual(changeStatement(p, 'Other').steps.map((s) => s.verdict), [undefined, undefined]);
  assert.equal(addStep(p, 'More', 'me').complete, false);
});

test('a proof title can be changed and cleared', () => {
  const p = { ...newProof('p1', 1), title: 'AI-generated title', summary: { title: 'AI-generated title' } };
  const titled = changeTitle(p, '  My proof  ');
  assert.equal(titled.title, 'My proof');
  assert.equal(titled.summary, p.summary, 'renaming preserves the AI summary');
  assert.equal(changeTitle(titled, 'A replacement').title, 'A replacement');
  assert.equal(changeTitle(titled, '').title, '');
});

test('a proof is complete only when every step is right', () => {
  const p = start();
  assert.equal(withChecks(p, [{ step: 1, verdict: 'ok' }, { step: 2, verdict: 'gap', hint: 'h', more: 'm' }], true).complete, false);
  assert.equal(withChecks(p, [{ step: 1, verdict: 'ok' }, { step: 2, verdict: 'ok' }], false).complete, false);
  assert.equal(withChecks(newProof('e', 1), [], true).complete, false);
});

test('every text for the AI holds the proof, the format and the language', () => {
  for (const kind of KINDS) {
    const text = ask(kind, start(), { lang: 'fr', results: shared.nodes, tools: shared.tools });
    assert.match(text, /@@ end/);
    assert.match(text, /must be in French/);
    if (kind !== 'photo') assert.ok(text.includes('Multiply by $x$'), kind);
  }
  assert.match(ask('check', start(), { lang: 'en' }), /NEVER give the correction/);
});

test('an answer is read whatever surrounds it, with its LaTeX intact', () => {
  const answer = 'Sure!\n```text\n@@ remark\nUse $\\frac{a}{b}$.\n@@ step\nLet $\\nu=\\bar x$.\nThen done.\n@@ end\n```\nGood luck @@ step no';
  assert.deepEqual(readAnswer('next', answer, start()), { step: 'Let $\\nu=\\bar x$.\nThen done.', remark: 'Use $\\frac{a}{b}$.' });
  assert.deepEqual(blocks('nothing'), []);
  assert.throws(() => readAnswer('next', 'Let x be', start()), { code: 'format' });
});

test('a check must be about this proof, and judge every step once', () => {
  const p = start();
  const say = (lines, s = stamp(p)) => `@@ proof ${s}\n${lines}\n@@ complete no\n@@ end`;
  const r = readAnswer('check', say('@@ check 1 ok\n@@ check 2 wrong\n@@ hint\nLook at the sign.\n@@ more\nWhich hypothesis?'), p);
  assert.deepEqual(r, { checks: [{ step: 1, verdict: 'ok', hint: '', more: '' }, { step: 2, verdict: 'wrong', hint: 'Look at the sign.', more: 'Which hypothesis?' }], complete: false });
  assert.throws(() => readAnswer('check', say('@@ check 1 ok\n@@ check 2 ok', 'abc'), p), { code: 'old' });
  assert.throws(() => readAnswer('check', say('@@ check 1 ok'), p), { code: 'missing' });
  assert.throws(() => readAnswer('check', say('@@ check 1 ok\n@@ check 1 ok'), p), { code: 'missing' });
  assert.throws(() => readAnswer('check', say('@@ check 1 ok\n@@ check 2 perfect'), p), { code: 'format' });
});

test('a summary keeps only results and tools that exist', () => {
  const r = readAnswer('summary', '@@ title\nInverse\n@@ use rolle-theorem bounding, invented\nIt helps.\n@@ use made-up bounding\nNo.\n@@ trick\nMultiply.\n@@ intuition\nSigns.\n@@ feedback\nGood.\n@@ end', start(), { results: shared.nodes, tools: shared.tools });
  assert.deepEqual(r, { title: 'Inverse', uses: [{ node: 'rolle-theorem', tools: ['bounding'], how: 'It helps.' }], tricks: ['Multiply.'], intuition: 'Signs.', feedback: 'Good.' });
});

test('the graph: ShareTools colours, and mine never pass for reviewed', () => {
  const c = colours(shared.nodes);
  assert.deepEqual(['rolle-theorem', 'riemann-hypothesis', 'pi-normal'].map((x) => c.get(x)), ['white', 'green', 'red']);
  const g = personalGraph([{ id: 'a', title: 'A', uses: [{ node: 'rolle-theorem' }, { node: 'gone' }] }, { id: 'b', title: 'B', uses: [{ node: 'pi-normal' }] }], shared.nodes);
  const by = new Map(g.items.map((n) => [n.id, n]));
  assert.deepEqual([by.get('my-a').colour, by.get('my-b').colour], ['mine', 'mine-conditional']);
  for (const n of g.items) for (const u of n.uses) assert.ok(by.get(u).layer < n.layer, `${u} before ${n.id}`);
  assert.equal(new Set(g.items.map((n) => `${n.layer} ${n.row}`)).size, g.items.length, 'no two in one place');
  assert.deepEqual(personalGraph([], shared.nodes), { items: [], layers: 0, rows: 0 });
});

test('a backup comes back the same, and a hostile one is cleaned', () => {
  const p = checked(start());
  const theorem = { id: 'p1', statement: 'S', saved: 3, title: 'T', uses: [], tricks: ['k'], intuition: 'i', feedback: 'f' };
  assert.deepEqual(fromFile(toFile([p], [theorem])), { proofs: [p], theorems: [theorem] });
  for (const bad of ['x', '{}', '{"app":"maths-editor","version":9}']) assert.equal(fromFile(bad), null);
  const { proofs } = fromFile(JSON.stringify({ app: 'maths-editor', version: 1, proofs: [{ id: '../x' }, { id: 'y', statement: 5, photo: 'https://evil.example/x.png', complete: true, steps: [{ text: 'a', by: 'z', verdict: 'gap' }, null] }] }));
  assert.equal(proofs.length, 1);
  assert.deepEqual([proofs[0].photo, proofs[0].statement, proofs[0].complete, proofs[0].steps.length, proofs[0].steps[0].by], [null, '', false, 1, 'me']);
});

test('the two languages say the same things', () => {
  const shape = (o) => Object.fromEntries(Object.entries(o).sort().map(([k, v]) => [k, v && typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepEqual(shape(TEXTS.fr), shape(TEXTS.en));
});

test('backup import confirmation is localized and shows both counts', () => {
  assert.match(TEXTS.fr.confirmImport(2, 3), /2 démonstration.*3 théorème/);
  assert.match(TEXTS.en.confirmImport(2, 3), /2 proof.*3 theorem/);
});
