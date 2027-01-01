import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createLink } from '../server/link.mjs';
import { createApp } from '../server/server.mjs';
import { addStep, changeStatement, newProof, stamp } from '../src/proof.js';
import { TOOLS } from '../src/tools.js';

const { nodes: results, tools } = JSON.parse(await readFile('data/sharetools.json', 'utf8'));
const CODE = 'c'.repeat(43);
const PHOTO = `data:image/jpeg;base64,${Buffer.from('picture').toString('base64')}`;
const proof = () => addStep(changeStatement({ ...newProof('p1', 1), photo: PHOTO }, 'If $x>0$ then $\\frac1x>0$.'), 'Suppose $\\frac1x\\le0$.', 'me');

async function start(t, options = {}) {
  const server = createApp({ dir: 'src', link: createLink({ results, tools, ...options }) });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const root = `http://127.0.0.1:${server.address().port}`;
  const post = async (path, body, headers = {}) => {
    const r = await fetch(root + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, json: text ? JSON.parse(text) : null };
  };
  const rpc = (method, params, code = CODE) => post(`/mcp/${code}`, { jsonrpc: '2.0', id: 1, method, params });
  const use = async (name, args = {}, code = CODE) => (await rpc('tools/call', { name, arguments: args }, code)).json.result;
  const show = (p, code = CODE, lang = 'en') => post(`/link/${code}/proof`, { proof: p, lang });
  /** The page: collects the changes until it is closed. */
  const page = async (code = CODE) => {
    const stop = new AbortController();
    const changes = [];
    const r = await fetch(`${root}/link/${code}/events`, { signal: stop.signal });
    (async () => { let text = ''; for await (const c of r.body) { text += Buffer.from(c); const parts = text.split('\n\n'); text = parts.pop(); for (const x of parts) if (x.startsWith('data: ')) changes.push(JSON.parse(x.slice(6))); } })().catch(() => {});
    return { changes, close: () => stop.abort(), until: async (n) => { for (let i = 0; i < 100 && changes.length < n; i += 1) await new Promise((k) => { setTimeout(k, 10); }); assert.equal(changes.length, n); } };
  };
  return { root, post, rpc, use, show, page };
}
const said = (r) => r.content[0].text;

test('both protocols: the handshake of before, and the one of July 2026', async (t) => {
  const s = await start(t);
  const hello = (await s.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} })).json.result;
  assert.equal(hello.protocolVersion, '2025-06-18');
  assert.match(hello.instructions, /read_proof first/);
  assert.equal((await s.rpc('initialize', { protocolVersion: '1999-01-01' })).json.result.protocolVersion, '2025-11-25');
  assert.deepEqual(await s.post(`/mcp/${CODE}`, { jsonrpc: '2.0', method: 'notifications/initialized' }), { status: 202, json: null });
  assert.equal((await fetch(`${s.root}/mcp/${CODE}`)).status, 405);
  const list = (await s.rpc('tools/list')).json.result.tools;
  assert.deepEqual(list.map((x) => x.name), TOOLS.map((x) => x.name));
  assert.ok(list.every((x) => x.inputSchema.type === 'object' && !('kind' in x)));
  const _meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  const found = (await s.rpc('server/discover', { _meta })).json.result;
  assert.deepEqual([found.resultType, found.supportedVersions[0], found.cacheScope], ['complete', '2026-07-28', 'public']);
  assert.equal((await s.rpc('tools/list', { _meta })).json.result.resultType, 'complete');
  const old = await s.rpc('tools/list', { _meta: { ..._meta, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } });
  assert.deepEqual([old.status, old.json.error.code], [400, -32022]);
  assert.equal((await s.rpc('nothing', { _meta })).status, 404);
  const mixed = await s.post(`/mcp/${CODE}`, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta } }, { 'mcp-protocol-version': '2025-11-25' });
  assert.deepEqual([mixed.status, mixed.json.error.code], [400, -32020]);
});

test('the AI reads the proof, sees the photo, adds a step, and the page gets it', async (t) => {
  const s = await start(t);
  assert.match(said(await s.use('read_proof')), /No proof is open/);
  const page = await s.page();
  await s.show(proof(), CODE, 'fr');
  const read = said(await s.use('read_proof'));
  assert.match(read, /Write in French/);
  assert.ok(read.includes('Suppose $\\frac1x\\le0$.') && read.includes(stamp(proof())));
  assert.deepEqual((await s.use('read_photo')).content[0], { type: 'image', data: Buffer.from('picture').toString('base64'), mimeType: 'image/jpeg' });
  assert.match(said(await s.use('add_step', { step: 'Multiply by $x$: $\frac11\le0$.', remark: 'The sign.' })), /on the page.*step 2/);      // "\f" lost its backslash in JSON
  await page.until(1);
  assert.deepEqual([page.changes[0].kind, page.changes[0].proof, page.changes[0].stamp], ['next', 'p1', stamp(proof())]);
  assert.match(page.changes[0].result.step, /\\frac11/);
  assert.match(said(await s.use('add_step', { step: 'Multiply by $x$: $\frac11\le0$.' })), /already/);
  assert.match(said(await s.use('read_proof')), /Step 2 \(written by an AI; not checked\)/);
  page.close();
});

test('a check needs the exact proof and every step, and only then can it be summed up', async (t) => {
  const s = await start(t);
  await s.show(proof());
  const ok = { stamp: stamp(proof()), steps: [{ number: 1, verdict: 'ok' }], complete: true };
  assert.match(said(await s.use('check_proof', { ...ok, stamp: 'other' })), /changed since/);
  assert.match(said(await s.use('check_proof', { ...ok, steps: [] })), /exactly once/);
  assert.match(said(await s.use('check_proof', { ...ok, steps: [{ number: 1, verdict: 'perfect' }] })), /missing or wrong/);
  assert.match(said(await s.use('write_summary', { title: 'T', uses: [], intuition: 'i', feedback: 'f' })), /not complete/);
  assert.match(said(await s.use('write_statement', { statement: 'Other' })), /already has steps/);
  assert.match(said(await s.use('check_proof', ok)), /complete/);
  assert.equal((await s.use('write_summary', { title: 'T', uses: [{ result: 'rolle-theorem', tools: ['bounding', 'no'], how: 'h' }, { result: 'made-up', how: 'x' }], intuition: 'i', feedback: 'f' })).isError, false);
  const page = await s.page();
  await page.until(2);
  assert.deepEqual(page.changes[1].result.uses, [{ node: 'rolle-theorem', tools: ['bounding'], how: 'h' }]);
  page.close();
});

test('a phone that left gets everything when it is back, once', async (t) => {
  const s = await start(t);
  const before = await s.page();
  await s.show(proof());
  before.close();
  await new Promise((r) => { setTimeout(r, 50); });
  assert.match(said(await s.use('give_hint', { hint: 'Look at the sign.', clearer: 'Of $x$.' })), /when the person comes back/);
  const after = await s.page();
  await after.until(1);
  await s.post(`/link/${CODE}/taken`, { id: after.changes[0].id });
  after.close();
  const later = await s.page();
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(later.changes.length, 0);
  later.close();
});

test('nobody gets in without the code, and nothing is kept', async (t) => {
  let time = 1e12;
  const s = await start(t, { now: () => time });
  await s.show(proof());
  assert.match(said(await s.use('read_proof', {}, 'd'.repeat(43))), /No proof is open/);
  for (const path of ['/mcp/short', '/mcp/', `/mcp/${CODE}/x`, '/link/short/proof', `/link/${CODE}/other`]) assert.equal((await s.post(path, {})).status, 404, path);
  const evil = { origin: 'https://evil.example' };
  assert.equal((await s.post(`/link/${CODE}/proof`, { proof: null }, evil)).status, 403);
  assert.equal((await s.post(`/mcp/${CODE}`, { jsonrpc: '2.0', id: 1, method: 'ping' }, evil)).status, 403);
  assert.equal((await s.post(`/mcp/${CODE}`, { jsonrpc: '2.0', id: 1, method: 'ping' }, { origin: 'https://claude.ai' })).status, 200);
  assert.equal((await s.post(`/link/${CODE}/proof`, { proof: { id: 'p', statement: 'x'.repeat(3.1e6) } })).status, 413);
  assert.equal((await s.post(`/link/${CODE}/proof`, { proof: { id: '../x' } })).status, 400);
  time += 3_700_000;
  await s.show(null, 'e'.repeat(43));                                  // any new page sweeps the old ones
  assert.match(said(await s.use('read_proof')), /No proof is open/);
  await s.show(proof());
  await s.post(`/link/${CODE}/end`, {});
  assert.match(said(await s.use('read_proof')), /No proof is open/);
});

test('known results are found by words, in either language', async (t) => {
  const s = await start(t);
  const found = said(await s.use('find_results', { words: 'rolle' }));
  assert.match(found, /^rolle-theorem: /);
  assert.match(found, /bounding: /);
  assert.match(said(await s.use('find_results', { words: 'théorème gendarmes' })), /squeeze-theorem/);
  assert.match(said(await s.use('find_results', { words: 'zzzz' })), /No result holds/);
  for (let i = 0; i < 61; i += 1) await s.use('read_proof');
  await s.show(proof());
  for (let i = 0; i < 60; i += 1) await s.use('read_proof');
  assert.match(said(await s.use('read_proof')), /Too many calls/);
});

test('an AI that stays gets what the person clicks, and is let go after a long silence', async (t) => {
  const s = await start(t, { wait: 60, lost: 80 });
  const heard = [];
  const stop = new AbortController();
  await s.show(proof());
  const r = await fetch(`${s.root}/link/${CODE}/events`, { signal: stop.signal });
  (async () => { let text = ''; for await (const c of r.body) { text += Buffer.from(c); const parts = text.split('\n\n'); text = parts.pop(); for (const x of parts) if (x.startsWith('event: ai\n')) { const a = JSON.parse(x.split('data: ')[1]); heard.push(`${a.ai}${a.asked ? `+${a.asked}` : ''}`); } } })().catch(() => {});
  const ask = (kind) => s.post(`/link/${CODE}/ask`, { kind, proof: proof(), lang: 'fr' });
  const pause = (ms) => new Promise((k) => { setTimeout(k, ms); });

  // a click while it waits
  const waiting = s.use('wait_for_request');
  await pause(20);
  assert.equal((await ask('hint')).status, 204);
  const told = said(await waiting);
  assert.match(told, /asks: hint\. Call give_hint/);
  assert.match(told, /Write in French/);
  assert.match(said(await s.use('give_hint', { hint: 'a', clearer: 'b' })), /Now call wait_for_request again/);
  // a click while it works is kept; the last one wins
  await ask('next');
  await ask('check');
  assert.match(said(await s.use('wait_for_request')), /asks: check/);
  // silence: told to go on, then to stop
  for (let i = 0; i < 5; i += 1) assert.match(said(await s.use('wait_for_request')), /Nothing yet/);
  assert.match(said(await s.use('wait_for_request')), /stop waiting/);
  // two conversations: the newest waits
  const first = s.use('wait_for_request');
  await pause(10);
  const second = s.use('wait_for_request');
  assert.match(said(await first), /Another conversation/);
  await ask('summary');
  assert.match(said(await second), /asks: summary/);
  await pause(120);                                                    // it never came back
  stop.abort();
  assert.deepEqual(heard.slice(0, 5), ['away', 'listening', 'working', 'working', 'working+next']);
  assert.equal(heard.at(-1), 'away');

  // an AI that hangs up is away at once, and a request waits for the next one
  const gone = new AbortController();
  const cut = fetch(`${s.root}/mcp/${CODE}`, { method: 'POST', signal: gone.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'wait_for_request' } }) }).then((x) => x.text());
  await pause(20);
  gone.abort();
  await assert.rejects(cut);
  await pause(20);
  await ask('hint');
  assert.match(said(await s.use('wait_for_request')), /asks: hint/);
  // what is refused
  assert.equal((await ask('constructor')).status, 400);
  assert.equal((await s.post(`/link/${CODE}/ask`, { kind: 'hint', proof: null })).status, 400);
  assert.match(said(await s.use('wait_for_request', {}, 'd'.repeat(43))), /No proof is open/);
});
