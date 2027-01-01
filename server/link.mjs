// The link between a page and the AI of the person who opened it. The AI talks to /mcp/CODE (Model
// Context Protocol over HTTP); the page to /link/CODE/... The code is a secret the page draws: whoever
// has the address can read and extend the proof that is open, and nothing else.
//
// A phone stops a page as soon as another app is in front, so the AI never waits for the page: the page
// leaves a copy of the open proof here, tools work on the copy, and the page takes what was done when
// it is back. Copies are in memory only, and forgotten an hour after the last sign of life.
import { BadAnswer } from '../src/ai.js';
import { apply } from '../src/change.js';
import { fromFile } from '../src/backup.js';
import { stamp } from '../src/proof.js';
import { INSTRUCTIONS, readCall, REQUESTS, TOOLS } from '../src/tools.js';

export const CODE = /^[A-Za-z0-9_-]{43}$/;
const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVER = { name: 'maths-editor', title: 'MathsEditor', version: '0.3.0' };
const VERSION = 'io.modelcontextprotocol/protocolVersion';
const MAX = { links: 500, bytes: 80e6, state: 3e6, call: 256e3, waiting: 50, perMinute: 60 };
const HOUR = 3_600_000;
// An AI that stays calls wait_for_request in a loop. claude.ai cuts a call after 240 s. After SILENT
// calls with no request it is told to stop: each one costs the person a little of their AI's allowance.
const WAIT = 200_000;
const SILENT = 6;
const LOST = 180_000;              // no call for this long: the AI is not there any more
const LANGUAGE = { fr: 'French', en: 'English' };
const WHY = {
  format: 'A field is missing or wrong: read the description of the tool, then call it again.',
  old: 'The proof changed since you read it. Call read_proof, then check that version.',
  missing: 'Judge every step exactly once: call read_proof and give one entry for each step.',
  steps: 'The proof already has steps: the statement can no longer be replaced.',
  incomplete: 'The proof is not complete yet: every step must first be judged ok by check_proof.',
};

class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }

export function createLink({ results, tools, now = Date.now, wait = WAIT, lost = LOST }) {
  const links = new Map();           // code -> { proof, lang, size, seen, waiting: [change], stream, calls,
                                     //   ai: 'away' | 'listening' | 'working', asked: kind, answer: (kind) => void, silent, timer }
  let ids = 0;

  function forget() {
    for (const [code, l] of links) if (!l.stream && now() - l.seen > HOUR) links.delete(code);
  }
  /** `create`: only a page makes a link; a call to an unknown code leaves nothing behind. */
  function link(code, create = false) {
    let l = links.get(code);
    if (!l && create) {
      forget();
      if (links.size >= MAX.links) throw new Refused(503, 'too many pages are linked: try again later');
      l = { proof: null, lang: 'en', size: 0, seen: now(), waiting: [], stream: null, calls: [], ai: 'away', asked: null, answer: null, silent: 0, timer: null };
      links.set(code, l);
    }
    return l;
  }

  // ---- the AI that stays ----
  const tell = (l) => l.stream?.write(`event: ai\ndata: ${JSON.stringify({ ai: l.ai, asked: l.asked })}\n\n`);
  /** The AI gave a sign of life. Without another one it is away. */
  function present(l, ai) {
    clearTimeout(l.timer);
    l.timer = ai === 'working' ? setTimeout(() => { l.silent = 0; present(l, 'away'); }, lost) : null;
    l.timer?.unref();
    if (l.ai !== ai) { l.ai = ai; tell(l); }
  }
  function request(l) {
    const kind = l.asked;
    l.asked = null;
    l.silent = 0;
    present(l, 'working');
    tell(l);
    return say(`The person asks: ${kind}. ${REQUESTS[kind]} Then call wait_for_request again.\n\n${describe(l)}`);
  }
  /** The result now, or a promise of it. `closed(f)`: f is called if the AI hangs up. */
  function listen(l, closed) {
    l.answer?.('replaced');
    if (l.asked && l.proof) return request(l);
    present(l, 'listening');
    return new Promise((resolve) => {
      const timer = setTimeout(() => finish('silent'), wait);
      function finish(why) {
        if (l.answer !== finish) return;
        clearTimeout(timer);
        l.answer = null;
        if (why === 'asked') { resolve(request(l)); return; }
        if (why === 'silent' && (l.silent += 1) < SILENT) { l.seen = now(); present(l, 'working'); resolve(say('Nothing yet. Call wait_for_request again now, and write nothing in the chat.')); return; }
        l.silent = 0;
        if (why !== 'replaced') present(l, 'away');
        resolve(say(why === 'replaced' ? 'Another conversation waits for the person now: stop waiting here.' : 'Nothing for a long time: stop waiting. Tell the person, in their language and in one sentence, to write "continue" here when they want you to listen again.'));
      }
      l.answer = finish;
      closed(() => finish('closed'));
    });
  }

  // ---- the page ----
  function keep(code, body) {
    const l = link(code, true);
    l.seen = now();
    l.lang = body?.lang === 'fr' ? 'fr' : 'en';
    const proof = body?.proof ? fromFile(JSON.stringify({ app: 'maths-editor', version: 1, proofs: [body.proof] }))?.proofs[0] : null;
    if (body?.proof && !proof) throw new Refused(400, 'not a proof');
    const size = proof ? JSON.stringify(proof).length : 0;
    if ([...links.values()].reduce((n, x) => n + x.size, 0) - l.size + size > MAX.bytes) throw new Refused(503, 'the server is full: try again later');
    Object.assign(l, { proof: proof ?? null, size });
  }
  /** A button of the page: the proof as it is there, and what the person wants. */
  function ask(code, body) {
    if (!Object.hasOwn(REQUESTS, body?.kind ?? '')) throw new Refused(400, 'unknown request');
    keep(code, body);
    const l = link(code);
    if (!l.proof) throw new Refused(400, 'no proof');
    l.asked = body.kind;
    if (l.answer) l.answer('asked'); else tell(l);
  }
  const taken = (code, body) => { const l = link(code); if (l) { l.seen = now(); l.waiting = l.waiting.filter((c) => c.id !== body?.id); } };
  function follow(code, request, response) {
    const l = link(code, true);
    l.stream?.end();                 // the newest page wins
    l.stream = response;
    l.seen = now();
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    response.write(': linked\n\n');
    tell(l);
    for (const change of l.waiting) response.write(`data: ${JSON.stringify(change)}\n\n`);
    const beat = setInterval(() => response.write(': beat\n\n'), 20_000);
    request.on('close', () => { clearInterval(beat); if (l.stream === response) l.stream = null; l.seen = now(); });
  }

  // ---- the AI ----
  function describe({ proof, lang }) {
    const verdict = (s) => ({ ok: 'judged ok', gap: `judged gap; hint given: ${s.hint}`, wrong: `judged wrong; hint given: ${s.hint}` })[s.verdict] ?? 'not checked';
    const steps = proof.steps.map((s, i) => `Step ${i + 1} (${s.by === 'ai' ? 'written by an AI' : 'written by the person'}; ${verdict(s)}):\n${s.text}`);
    return [`Write in ${LANGUAGE[lang]}.`, `STATEMENT\n${proof.statement || '(not written yet)'}`, proof.photo ? 'There is a photo of the statement: read_photo.' : '',
      `STEPS\n${steps.join('\n\n') || '(none yet)'}`, `Complete: ${proof.complete ? 'yes' : 'no'}`, `Stamp: ${stamp(proof)}`].filter(Boolean).join('\n\n');
  }
  function search(words) {
    const simple = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const wanted = simple(String(words ?? '')).split(/\s+/).filter(Boolean);
    const found = results.filter((r) => { const all = simple(`${r.id} ${r.title.fr} ${r.title.en} ${r.statement.en}`); return wanted.every((w) => all.includes(w)); });
    const rows = (wanted.length && found.length ? found : results).map((r) => (wanted.length && found.length ? `${r.id}: ${r.title.en}. ${r.statement.en}` : `${r.id}: ${r.title.en}`));
    return `${wanted.length && !found.length ? 'No result holds these words. All the names:\n' : ''}${rows.join('\n')}\n\nTOOLS AND TRICKS\n${tools.map((t) => `${t.id}: ${t.name.en}`).join('\n')}`;
  }
  const say = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });

  function call(code, name, args, closed) {
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) return null;
    if (tool.kind === 'results') return say(search(args?.words));
    const l = link(code);
    if (!l || (!l.proof && tool.kind !== 'wait')) return say('No proof is open. Ask the person to open MathsEditor, open or start a proof there, then to tell you.', true);
    l.seen = now();
    l.calls = l.calls.filter((t) => now() - t < 60_000);
    if (l.calls.push(now()) > MAX.perMinute) return say('Too many calls: wait a minute.', true);
    if (tool.kind === 'wait') return listen(l, closed);
    if (l.ai === 'working') present(l, 'working');
    if (tool.kind === 'read') return say(describe(l));
    if (tool.kind === 'image') {
      const m = /^data:(image\/\w+);base64,(.+)$/.exec(l.proof.photo ?? '');
      return m ? { content: [{ type: 'image', data: m[2], mimeType: m[1] }], isError: false } : say('There is no photo in this proof.', true);
    }
    if (tool.kind !== 'photo' && !l.proof.statement) return say('The statement is not written yet: the person writes it, or you copy it from the photo with write_statement.', true);
    if (l.waiting.length >= MAX.waiting) return say('The page has not come back for a while: ask the person to open it again.', true);
    let result;
    try { result = readCall(tool.kind, args, l.proof, { results, tools }); } catch (e) {
      if (!(e instanceof BadAnswer)) throw e;
      return say(WHY[e.code], true);
    }
    const last = l.proof.steps.at(-1);
    if (tool.kind === 'next' && last?.by === 'ai' && last.text === result.step) return say('This step is already on the page.');
    const change = { id: (ids += 1), proof: l.proof.id, stamp: stamp(l.proof), kind: tool.kind, result };
    l.proof = apply(l.proof, tool.kind, result);
    l.waiting.push(change);
    l.stream?.write(`data: ${JSON.stringify(change)}\n\n`);
    const there = l.stream ? 'It is on the page.' : 'It will be on the page when the person comes back to it.';
    const quiet = ['hint', 'check'].includes(tool.kind) ? ' In the chat, say only that it is on the page: no verdict explained, no hint repeated.' : '';
    return say(`${there}${quiet}${tool.kind === 'next' ? ` It is step ${l.proof.steps.length}. It is the person's turn now.` : ''}${tool.kind === 'check' && l.proof.complete ? ' The proof is complete: offer to sum it up (write_summary).' : ''}${l.ai === 'working' ? ' Now call wait_for_request again, and write nothing in the chat.' : ''}`);
  }

  /** One JSON-RPC message. Returns [HTTP status, body or null]. Speaks the protocol of July 2026 and those before it. */
  function mcp(code, message, headers = {}, closed = () => {}) {
    const { id, method, params } = message ?? {};
    const fail = (status, number, text, data) => [status, { jsonrpc: '2.0', id: id ?? null, error: { code: number, message: text, ...(data ? { data } : {}) } }];
    if (message?.jsonrpc !== '2.0' || typeof method !== 'string') return fail(400, -32600, 'not a JSON-RPC request');
    if (id === undefined) return [202, null];
    const version = params?._meta?.[VERSION];
    const modern = version !== undefined;
    if (modern && ![MODERN, ...LEGACY].includes(version)) return fail(400, -32022, 'Unsupported protocol version', { supported: [MODERN, ...LEGACY], requested: version });
    const done = (result, cache) => [200, { jsonrpc: '2.0', id, result: { ...(modern ? { resultType: 'complete', ...(cache ? { ttlMs: 3_600_000, cacheScope: 'public' } : {}), _meta: { 'io.modelcontextprotocol/serverInfo': SERVER } } : {}), ...result } }];
    if (modern && headers['mcp-protocol-version'] !== undefined && headers['mcp-protocol-version'] !== version) return fail(400, -32020, 'Header mismatch: MCP-Protocol-Version');
    const capabilities = { tools: {} };
    if (method === 'server/discover') return done({ supportedVersions: [MODERN, ...LEGACY], capabilities, instructions: INSTRUCTIONS }, true);
    if (method === 'initialize') return done({ protocolVersion: LEGACY.includes(params?.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities, serverInfo: SERVER, instructions: INSTRUCTIONS });
    if (method === 'ping') return done({});
    if (method === 'tools/list') return done({ tools: TOOLS.map(({ kind, ...t }) => t) }, true);
    if (method === 'tools/call') {
      const result = call(code, params?.name, params?.arguments, closed);
      if (result instanceof Promise) return [200, result.then((r) => done(r)[1])];
      return result ? done(result) : fail(modern ? 400 : 200, -32602, 'unknown tool');
    }
    return fail(modern ? 404 : 200, -32601, 'method not found');
  }

  async function body(request, max) {
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) throw new Refused(415, 'send JSON');
    if (Number(request.headers['content-length']) > max) throw new Refused(413, 'too large');      // before reading: the answer still gets through
    const chunks = [];
    let size = 0;
    for await (const chunk of request) { size += chunk.length; if (size > max) throw new Refused(413, 'too large'); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Refused(400, 'invalid JSON'); }
  }

  /** Answers /mcp/CODE and /link/...; false for any other address. */
  return async function handle(request, response, pathname) {
    const [, area, code, action, rest] = pathname.split('/');
    if (area !== 'mcp' && area !== 'link') return false;
    const send = (status, value) => { response.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(value ? { 'Content-Type': 'application/json' } : {}), ...(status === 405 ? { Allow: 'POST' } : {}) }); response.end(value ? JSON.stringify(value) : undefined); };
    try {
      // A page of another site must not use someone's code from their browser. An AI sends no Origin, or its own site's.
      const origin = request.headers.origin;
      const own = !origin || request.headers['sec-fetch-site'] === 'same-origin' || origin.replace(/^https?:\/\//, '') === request.headers.host;
      if (area === 'link' && code === 'here') { send(200, { ok: true }); return true; }
      if (!CODE.test(code ?? '') || rest !== undefined) throw new Refused(404, 'not found');
      if (area === 'mcp') {
        if (action !== undefined) throw new Refused(404, 'not found');
        if (!own && !/^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|chatgpt\.com|openai\.com)$/.test(origin)) throw new Refused(403, 'origin refused');
        if (request.method !== 'POST') throw new Refused(405, 'POST only');
        const message = await body(request, MAX.call);
        const [status, answer] = mcp(code, message, request.headers, (f) => response.on('close', f));
        if (!(answer instanceof Promise)) { send(status, answer); return true; }
        // A long wait: spaces before the JSON keep the proxies on the way from closing the line.
        response.writeHead(status, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/json', 'X-Accel-Buffering': 'no' });
        response.write(' ');
        const beat = setInterval(() => response.write(' '), 20_000);
        try { response.end(JSON.stringify(await answer)); } finally { clearInterval(beat); }
        return true;
      }
      if (!own) throw new Refused(403, 'origin refused');
      if (action === 'events' && request.method === 'GET') { follow(code, request, response); return true; }
      if (request.method !== 'POST') throw new Refused(405, 'POST only');
      if (action === 'proof') keep(code, await body(request, MAX.state));
      else if (action === 'ask') ask(code, await body(request, MAX.state));
      else if (action === 'taken') taken(code, await body(request, 1000));
      else if (action === 'end') { const l = links.get(code); l?.stream?.end(); l?.answer?.('closed'); clearTimeout(l?.timer); links.delete(code); } else throw new Refused(404, 'not found');
      send(204);
    } catch (e) {
      if (!(e instanceof Refused)) console.error(`link: ${e.stack ?? e}`);      // never the code
      if (!response.headersSent) send(e instanceof Refused ? e.status : 500, { error: e instanceof Refused ? e.message : 'the server failed' });
    }
    return true;
  };
}
