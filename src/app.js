// The page. The state is the address (#/, #/proof/ID, #/theorems, #/graph) and what store.js keeps.
import { ask, BadAnswer, readAnswer } from './ai.js';
import { fromFile, toFile } from './backup.js';
import { apply as applied } from './change.js';
import { personalGraph } from './graph.js';
import { createLink } from './link.js';
import { addStep, changeStatement, changeStep, changeTitle, newProof, removeStep, stamp } from './proof.js';
import * as store from './store.js';
import { render } from './text.js';
import { TEXTS } from './texts.js';

const memory = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* only a preference */ } } };
let lang = memory.get('lang') ?? (navigator.language?.startsWith('fr') ? 'fr' : 'en');
let t = TEXTS[lang] ?? TEXTS.en;
let shared = { nodes: [], tools: [] };
const main = document.querySelector('main');
const status = document.getElementById('status');
const say = (text) => { status.textContent = ''; setTimeout(() => { status.textContent = text; }, 30); };

/** An element. Text goes in as text; only maths() writes HTML. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
const maths = (text, props = {}) => { const el = h('div', { className: 'maths', ...props }); el.innerHTML = render(text); return el; };
const button = (text, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, text);
/** A button that asks once more before it deletes. */
const removeButton = (act, label = t.remove) => { const b = button(label, () => { if (b.dataset.sure) act(); else { b.dataset.sure = '1'; b.textContent = t.sure; setTimeout(() => { delete b.dataset.sure; b.textContent = label; }, 4000); } }, { className: 'quiet' }); return b; };
const id = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const nameOf = (p) => p.title || p.statement.replace(/\s+/g, ' ').slice(0, 120) || t.untitled;

function searchableCards(items, searchableText, renderCard) {
  const key = id();
  const input = h('input', { id: key, type: 'search', autocomplete: 'off', oninput: update });
  const results = h('div');
  function update() {
    const query = input.value.trim().toLowerCase();
    const matches = items.filter((item) => searchableText(item).toLowerCase().includes(query));
    results.replaceChildren(matches.length
      ? h('ul', { className: 'cards' }, matches.map(renderCard))
      : h('p', { className: 'muted' }, items.length ? t.noMatches : t.none));
  }
  update();
  return h('section', { className: 'search-list' }, h('label', { htmlFor: key }, t.search), input, results);
}

/** A text box with its preview. `save` gets the text. */
function editor({ label, value = '', help = '', action, save, cancel, rows = 4, allowEmpty = false }) {
  const key = id();
  const preview = maths(value, { className: 'maths preview' });
  const box = h('textarea', { id: key, rows, value, spellcheck: true, oninput: () => { preview.innerHTML = render(box.value); } });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (allowEmpty || box.value.trim()) save(box.value); } });
  return h('form', { className: 'editor', onsubmit: (e) => { e.preventDefault(); if (allowEmpty || box.value.trim()) save(box.value); } },
    h('label', { htmlFor: key }, label), help && h('p', { className: 'muted' }, help), box,
    h('p', { className: 'muted' }, t.preview), preview, h('div', { className: 'actions' }, h('button', { className: 'main' }, action), cancel && button(t.cancel, cancel)));
}

// ---- the link with the person's own AI ----
let page = null;                 // the open proof page: { id, take(proof, change) }
let linkable = false;
const link = createLink({
  // In place: drawing the page again would lose what is being typed.
  moved() { for (const el of document.querySelectorAll('.link .state')) { el.className = `state ${link.state}`; el.textContent = t.link[link.state]; } },
  heard() { page?.heard(); },
  async receive(change) {
    const proof = await store.get('proofs', change.proof);
    if (!proof) return;          // deleted here meanwhile
    if (['check', 'summary', 'photo'].includes(change.kind) && stamp(proof) !== change.stamp) { say(t.link.old); link.show(proof, lang); return; }
    const next = { ...applied(proof, change.kind, change.result), changed: Date.now() };
    await store.put('proofs', next);
    if (page?.id === change.proof) page.take(next, change);
    say(t.link.wrote);
  },
});
const copyText = async (text, box, done) => { try { await navigator.clipboard.writeText(text); say(done); } catch { box.focus(); box.select(); say(t.copyBy); } };

/** How to link an AI; the same on the first page and in a proof. */
function linkPart(redraw) {
  if (!linkable) return null;
  const l = t.link;
  const other = h('input', { id: 'other-address', type: 'text', autocomplete: 'off', spellcheck: false });
  const useOther = h('details', {}, h('summary', {}, l.other), h('label', { htmlFor: 'other-address' }, l.address.replace(/^1\. /, '')), other, button(l.use, () => { if (link.use(other.value)) redraw(); else say(l.bad); }));
  const on = link.state !== 'off';
  const address = on && h('input', { id: 'address', readOnly: true, value: link.address, onfocus: () => address.select() });
  const renew = on && button(l.renew, () => { if (renew.dataset.sure) { link.renew(); redraw(); } else { renew.dataset.sure = '1'; renew.textContent = l.renewSure; } }, { className: 'quiet' });
  return h('details', { className: 'link', open: linkPart.open, ontoggle: (e) => { linkPart.open = e.target.open; } },
    h('summary', {}, h('strong', {}, l.title), ' ', h('span', { className: `state ${link.state}` }, l[link.state])),
    h('p', {}, l.intro), location.protocol !== 'https:' && h('p', { className: 'clue' }, l.https),
    on ? [h('label', { htmlFor: 'address' }, l.address), address, h('div', { className: 'actions' }, button(l.copy, () => copyText(link.address, address, t.copied.split('.')[0]), { className: 'main' })), h('p', { className: 'muted' }, l.secret),
      h('p', {}, l.add), h('p', {}, l.talk, ' ', h('q', {}, l.stay)), h('div', { className: 'actions' }, button(l.stop, () => { link.turnOff(); redraw(); }), renew)]
      : [h('div', { className: 'actions' }, button(l.start, () => { link.turnOn(); redraw(); }, { className: 'main' })), useOther],
    h('p', { className: 'muted' }, l.privacy));
}
linkPart.open = false;

async function home() {
  const proofs = (await store.list('proofs')).sort((a, b) => b.changed - a.changed);
  const begin = async () => { const p = newProof(id(), Date.now()); await store.put('proofs', p); location.hash = `#/proof/${p.id}`; };
  main.replaceChildren(h('h1', {}, t.tagline), h('p', {}, t.intro), h('p', { className: 'muted' }, t.privacy), button(t.start, begin, { className: 'main' }), linkPart(home) ?? '',
    h('h2', {}, t.proofs), searchableCards(proofs, (p) => `${p.title ?? ''} ${p.statement}`, (p) => {
      const a = h('a', { href: `#/proof/${p.id}` }); a.innerHTML = render(nameOf(p));
      return h('li', {}, a, h('span', { className: 'muted' }, ` ${t.steps(p.steps.length)}${p.complete ? ` · ${t.done}` : ''}`));
    }), backup());
}

function backup() {
  const file = h('input', { type: 'file', accept: '.json,application/json', id: 'backup', onchange: async () => {
    const data = file.files[0] && fromFile(await file.files[0].text());
    if (!data) { say(t.badFile); return; }
    if (!window.confirm(t.confirmImport(data.proofs.length, data.theorems.length))) { file.value = ''; return; }
    await store.putAll(data);
    await show();
    say(t.imported(data.proofs.length, data.theorems.length));
  } });
  const save = async () => {
    const url = URL.createObjectURL(new Blob([toFile(await store.list('proofs'), await store.list('theorems'))], { type: 'application/json' }));
    h('a', { href: url, download: `maths-editor-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  return h('section', { className: 'backup' }, button(t.exportAll, save), h('label', { htmlFor: 'backup' }, t.importAll, ' ', file), h('p', { className: 'muted' }, t.importHelp));
}

/** A photo from a phone is far too large to keep: at most 1600 px, in JPEG. */
async function shrink(file) {
  const image = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = h('canvas', { width: Math.round(image.width * k), height: Math.round(image.height * k) });
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

async function proofPage(pid) {
  let proof = await store.get('proofs', pid);
  if (!proof) { location.hash = '#/'; return; }
  const ui = { title: false, statement: !proof.statement, step: null, kind: null, byHand: false, answer: '', draft: '', remark: null };
  const change = async (next, message) => { proof = { ...next, changed: Date.now() }; draw(); link.show(proof, lang); try { await store.put('proofs', proof); if (message) say(message); } catch (e) { console.error(e); say(t.failed); } };

  function statementPart() {
    const pick = h('input', { type: 'file', accept: 'image/*', id: 'photo', onchange: async () => {
      if (!pick.files[0]) return;
      try { await change({ ...proof, photo: await shrink(pick.files[0]) }); } catch { say(t.badPhoto); }
    } });
    return h('section', {}, h('h1', {}, proof.title || t.statement),
      ui.title ? editor({ label: t.proofName, value: proof.title, action: t.save, allowEmpty: true, save: (title) => { ui.title = false; change(changeTitle(proof, title), t.proofNameSaved); }, cancel: () => { ui.title = false; draw(); } })
        : button(t.editProofName, () => { ui.title = true; draw(); }, { className: 'quiet' }),
      proof.photo && h('figure', {}, h('img', { src: proof.photo, alt: t.photo }), button(t.removePhoto, () => change({ ...proof, photo: null }), { className: 'quiet' })),
      ui.statement ? editor({ label: t.statement, value: proof.statement, help: t.statementHelp, action: t.save, save: (s) => { ui.statement = false; change(changeStatement(proof, s)); }, cancel: proof.statement && (() => { ui.statement = false; draw(); }) })
        : h('div', {}, maths(proof.statement, { className: 'maths statement' }), button(t.edit, () => { ui.statement = true; draw(); }, { className: 'quiet' })),
      !proof.photo && !proof.steps.length && h('div', { className: 'photo' }, h('label', { htmlFor: 'photo' }, t.photo, ' ', pick), h('p', { className: 'muted' }, t.photoHelp)));
  }

  function stepPart(s, i) {
    if (ui.step === i) return h('li', { className: 'step' }, editor({ label: t.step(i + 1), value: s.text, action: t.save, save: (text) => { ui.step = null; change(changeStep(proof, i, text)); }, cancel: () => { ui.step = null; draw(); } }));
    const clue = (label, text) => h('div', { className: 'clue' }, h('strong', {}, label), maths(text));
    const reveal = () => change({ ...proof, steps: proof.steps.map((x, k) => (k === i ? { ...x, seen: 2 } : x)) });
    return h('li', { className: `step ${s.verdict ?? ''}` },
      h('p', { className: 'head' }, h('strong', {}, t.step(i + 1)), ` · ${t[s.by]} · `, h('span', { className: 'verdict' }, s.verdict ? t.verdicts[s.verdict] : t.unchecked)),
      maths(s.text), s.hint && clue(t.clue, s.hint), s.more && (s.seen === 2 ? clue(t.moreClue, s.more) : button(t.moreClue, reveal)),
      h('div', { className: 'actions' }, button(t.edit, () => { ui.step = i; draw(); }, { className: 'quiet' }), removeButton(() => change(removeStep(proof, i)))));
  }

  /** Whether the linked AI listens; if not, the one sentence that makes it listen. */
  function ears() {
    const { ai, asked } = link.ai;
    if (ai === 'working') return [h('p', { className: 'listens' }, asked ? t.link.next(t.kinds[asked]) : t.link.working)];
    if (ai === 'listening') return [h('p', { className: 'listens' }, t.link.listening)];
    const phrase = h('input', { id: 'phrase', readOnly: true, value: t.link.stay });
    return [asked && h('p', { className: 'listens' }, t.link.kept(t.kinds[asked])), h('label', { htmlFor: 'phrase' }, t.link.once), phrase,
      h('div', { className: 'actions' }, button(t.link.copyPhrase, () => copyText(phrase.value, phrase, t.link.copiedPhrase), { className: 'main' }),
        h('a', { href: `https://claude.ai/new?q=${encodeURIComponent(t.link.stay)}`, target: '_blank', rel: 'noopener noreferrer' }, t.link.openClaude))].filter(Boolean);
  }
  /** In place: drawing the page again would lose what is being typed. */
  const heard = () => main.querySelector('.ears')?.replaceChildren(...ears());

  function aiPart() {
    const kinds = [...(proof.photo ? ['photo'] : []), 'next', 'hint', ...(proof.steps.length ? ['check'] : []), ...(proof.complete ? ['summary'] : [])];
    const choose = (kind) => { if (kind !== 'photo' && !proof.statement) { say(t.needStatement); return; } ui.kind = ui.kind === kind ? null : kind; ui.answer = ''; draw(); };
    const linkedNow = link.state !== 'off' && !ui.byHand;
    const press = async (kind) => {
      if (kind !== 'photo' && !proof.statement) { say(t.needStatement); return; }
      try { await link.ask(kind, proof, lang); } catch (e) { console.error(e); say(t.link.lost); }
    };
    const part = h('section', { className: 'ai' }, h('h2', {}, t.withAi), h('div', { className: 'actions' }, kinds.map((k) => (linkedNow ? button(t.kinds[k], () => press(k)) : button(t.kinds[k], () => choose(k), { 'aria-pressed': String(ui.kind === k) })))));
    if (linkedNow) part.append(h('div', { className: 'ears', role: 'status' }, ears()));
    if (ui.remark) part.append(h('div', { className: 'clue' }, h('strong', {}, ui.remark.label), maths(ui.remark.text), ui.remark.more && button(t.moreClue, () => { ui.remark = { label: t.moreClue, text: `${ui.remark.text}\n\n${ui.remark.more}` }; draw(); })));
    const linked = linkPart(draw);
    if (linked) part.append(linked);
    if (link.state !== 'off') part.append(button(ui.byHand ? t.link.byLink : t.link.byHand, () => { ui.byHand = !ui.byHand; ui.kind = null; draw(); }, { className: 'quiet' }));
    if (linkedNow || !kinds.includes(ui.kind)) return part;
    const text = h('textarea', { id: 'ask', rows: 6, readOnly: true, value: ask(ui.kind, proof, { lang, results: shared.nodes, tools: shared.tools }) });
    const copy = () => copyText(text.value, text, t.copied);
    const answer = h('textarea', { id: 'answer', rows: 6, value: ui.answer, oninput: () => { ui.answer = answer.value; } });
    part.append(h('p', {}, t.kindHelp[ui.kind]), h('label', { htmlFor: 'ask' }, t.copy), text, button(t.copy.replace(/^1\. /, ''), copy, { className: 'main' }),
      h('label', { htmlFor: 'answer' }, t.answer), answer, button(t.apply, () => apply(answer.value), { className: 'main' }));
    return part;
  }

  function apply(answer) {
    let r;
    try { r = readAnswer(ui.kind, answer, proof, { results: shared.nodes, tools: shared.tools }); } catch (e) {
      if (!(e instanceof BadAnswer)) throw e;
      say(t.errors[e.code]);
      return;
    }
    const kind = ui.kind;
    Object.assign(ui, { kind: null, answer: '', remark: null });
    told(kind, r);
    change(applied(proof, kind, r), kind === 'next' && r.step ? t.stepAdded : kind === 'check' ? t.checked : '');
  }
  /** What an answer changes around the proof: the AI's words, the editor. */
  function told(kind, r) {
    if (kind === 'photo') ui.statement = false;
    if (kind === 'next') ui.remark = r.remark ? { label: t.aiSays, text: r.remark } : null;
    if (kind === 'hint') ui.remark = { label: t.clue, text: r.hint, more: r.more };
  }

  function draw() {
    const keep = async () => { await store.put('theorems', { id: proof.id, statement: proof.statement, saved: Date.now(), ...proof.summary }); say(t.kept); };
    const next = editor({ label: t.newStep, value: ui.draft, action: t.add, save: (s) => { ui.draft = ''; ui.remark = null; change(addStep(proof, s, 'me')); } });
    next.querySelector('textarea').addEventListener('input', (e) => { ui.draft = e.target.value; });
    main.replaceChildren(statementPart(),
      proof.statement ? h('section', {}, h('h2', {}, t.proof), h('ol', { className: 'steps' }, proof.steps.map(stepPart)), !proof.complete && next) : '',
      proof.complete ? h('section', { className: 'complete' }, h('h2', {}, t.complete), h('p', {}, t.completeHelp), proof.summary && [summaryPart(proof.summary), button(t.keep, keep, { className: 'main' })]) : '',
      aiPart(), h('p', { className: 'end' }, removeButton(async () => { await store.remove('proofs', proof.id); location.hash = '#/'; }, t.removeProof)));
  }
  /** The linked AI's change: drawn again without losing what is being typed. */
  function take(next, { kind, result }) {
    const typing = document.activeElement?.closest?.('.editor') && document.activeElement;
    const [value, start] = typing ? [typing.value, typing.selectionStart] : [];
    const which = typing && [...main.querySelectorAll('.editor textarea')].indexOf(typing);
    proof = next;
    told(kind, result);
    draw();
    const box = typing && main.querySelectorAll('.editor textarea')[which];
    if (box) { box.value = value; box.dispatchEvent(new Event('input')); box.focus({ preventScroll: true }); box.setSelectionRange(start, start); }
    link.show(proof, lang);
    const fresh = kind === 'next' || kind === 'photo' ? main.querySelector(kind === 'next' ? '.step:last-child' : '.statement') : main.querySelector(kind === 'hint' ? '.ai .clue' : '.steps');
    fresh?.classList.add('fresh');
    if (!typing) fresh?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  page = { id: pid, take, heard };
  link.show(proof, lang);
  draw();
}

const result = (rid) => shared.nodes.find((n) => n.id === rid);
const toolName = (tid) => shared.tools.find((x) => x.id === tid)?.name[lang] ?? tid;
function summaryPart(s) {
  const block = (title, text) => text && h('div', {}, h('h3', {}, title), maths(text));
  const item = (text) => { const li = h('li'); li.innerHTML = render(text); return li; };
  return h('div', { className: 'summary' }, block(t.intuition, s.intuition),
    s.uses.length ? h('div', {}, h('h3', {}, t.rests), h('ul', {}, s.uses.map((u) => item(`${result(u.node)?.title[lang] ?? u.node}${u.tools.length ? ` (${u.tools.map(toolName).join(', ')})` : ''}${u.how ? ` : ${u.how}` : ''}`)))) : null,
    s.tricks.length ? h('div', {}, h('h3', {}, t.tricks), h('ul', {}, s.tricks.map(item))) : null, block(t.feedback, s.feedback));
}

async function theoremsPage() {
  const mine = (await store.list('theorems')).sort((a, b) => b.saved - a.saved);
  main.replaceChildren(h('h1', {}, t.theorems), searchableCards(mine, (m) => `${m.title ?? ''} ${m.statement}`, (m) => h('li', { id: `my-${m.id}` }, maths(m.title || t.untitled, { className: 'maths title' }), maths(m.statement), h('details', {}, h('summary', {}, t.proof), summaryPart(m), h('a', { href: `#/proof/${m.id}` }, t.proof)),
    removeButton(async () => { await store.remove('theorems', m.id); show(); }))), backup());
}

const svg = (tag, props = {}, ...children) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) el.setAttribute(k, v); el.append(...children); return el; };
/** A title without LaTeX, for the drawing. */
const plain = (s) => s.replace(/\\frac\s*\{?(\w)\}?\s*\{?(\w)\}?/g, '$1/$2').replace(/\\(pi|gamma|zeta|infty)/g, (_, x) => ({ pi: 'π', gamma: 'γ', zeta: 'ζ', infty: '∞' })[x]).replace(/\\left|\\right|[\\${}]/g, '');
function lines(text, width = 22) {
  const out = [''];
  for (const w of text.split(/\s+/)) { if (out.at(-1) && `${out.at(-1)} ${w}`.length > width) out.push(w); else out[out.length - 1] = `${out.at(-1)} ${w}`.trim(); }
  return out.length > 3 ? [...out.slice(0, 2), `${out[2]}…`] : out;
}

async function graphPage() {
  const g = personalGraph(await store.list('theorems'), shared.nodes);
  const [W, H, GX, GY] = [180, 64, 60, 22];
  const place = new Map(g.items.map((n) => [n.id, { x: 10 + n.layer * (W + GX), y: 10 + n.row * (H + GY) }]));
  const card = h('div', { className: 'card', 'aria-live': 'polite' });
  const open = (n) => card.replaceChildren(maths(n.mine ? n.mine.title : n.node.title[lang], { className: 'maths title' }), h('p', { className: 'muted' }, t.colours[n.colour]), maths(n.mine ? n.mine.statement : n.node.statement[lang]));
  const drawing = svg('svg', { width: g.layers * (W + GX), height: g.rows * (H + GY) + 10, role: 'group', 'aria-label': t.graph });
  for (const n of g.items) for (const u of n.uses) {
    const [a, b] = [place.get(u), place.get(n.id)];
    const mid = (a.x + W + b.x) / 2;
    drawing.append(svg('path', { class: 'link', d: `M${a.x + W} ${a.y + H / 2} C${mid} ${a.y + H / 2} ${mid} ${b.y + H / 2} ${b.x} ${b.y + H / 2}` }));
  }
  for (const n of g.items) {
    const { x, y } = place.get(n.id);
    const words = lines(plain(n.mine ? n.mine.title : n.node.title[lang]));
    const box = svg('g', { class: `node ${n.colour}`, tabindex: 0, role: 'button', transform: `translate(${x} ${y})`, 'aria-label': `${words.join(' ')} (${t.colours[n.colour]})` }, svg('rect', { width: W, height: H, rx: 6 }),
      ...words.map((w, i) => svg('text', { x: W / 2, y: H / 2 + 5 + (i - (words.length - 1) / 2) * 17, 'text-anchor': 'middle' }, w)));
    box.addEventListener('click', () => open(n));
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(n); } });
    drawing.append(box);
  }
  main.replaceChildren(h('h1', {}, t.graph), ...(g.items.length ? [h('p', { className: 'muted' }, t.graphHelp), h('div', { className: 'graph' }, drawing), card,
    h('ul', { className: 'legend' }, Object.entries(t.colours).map(([c, label]) => h('li', {}, h('span', { className: `mark ${c}`, 'aria-hidden': 'true' }), label)))] : [h('p', { className: 'muted' }, t.graphEmpty)]));
}

async function show() {
  const [, name, arg] = location.hash.split('/');
  page = null;
  for (const a of document.querySelectorAll('nav a')) { if (a.hash === (name ? `#/${name}` : '#/')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  status.textContent = '';
  try { await ({ proof: () => proofPage(arg), theorems: theoremsPage, graph: graphPage }[name] ?? home)(); if (!page) link.show(null, lang); } catch (e) { console.error(e); main.replaceChildren(h('p', { className: 'clue' }, t.failed)); }
}

function frame() {
  t = TEXTS[lang] ?? TEXTS.en;
  document.documentElement.lang = lang;
  document.title = t.name;
  for (const el of document.querySelectorAll('[data-text]')) el.textContent = t[el.dataset.text];
  const dark = document.documentElement.dataset.board === 'black';
  document.getElementById('board').textContent = dark ? t.light : t.dark;
}
document.documentElement.dataset.board = memory.get('board') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'black' : 'white');
document.getElementById('board').addEventListener('click', () => { const d = document.documentElement.dataset; d.board = d.board === 'black' ? 'white' : 'black'; memory.set('board', d.board); frame(); });
document.getElementById('lang').addEventListener('click', () => { lang = lang === 'fr' ? 'en' : 'fr'; memory.set('lang', lang); frame(); show(); });
addEventListener('hashchange', () => { show(); scrollTo(0, 0); });
frame();
linkable = await link.available();
shared = await fetch('sharetools.json').then((r) => r.json()).catch(() => shared);
await show();
