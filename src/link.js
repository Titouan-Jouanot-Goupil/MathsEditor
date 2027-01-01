// The page's side of the link with the person's own AI (server/link.mjs). Off until they turn it on:
// then the proof that is open is sent to this site's server, which shows it to their AI and nobody else.
const KEY = 'link';
const PATTERN = /(?:^|\/mcp\/)([A-Za-z0-9_-]{43})\/?$/;
const at = (path) => new URL(path, document.baseURI).href;
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const write = (code) => { try { if (code) localStorage.setItem(KEY, code); else localStorage.removeItem(KEY); } catch { /* it lasts until the page closes */ } };
const post = (code, action, body = {}) => fetch(at(`link/${code}/${action}`), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** `receive(change)` does one change; `moved()` is told when the link goes on, off, or is cut; `heard()` when the AI starts or stops listening. */
export function createLink({ receive, moved, heard = () => {} }) {
  let code = read();
  let stream = null;
  let state = 'off';               // off, waiting (no answer from the server), on
  let ai = { ai: 'away', asked: null };      // the AI: away, listening, working; asked: a request it has not read yet
  let last = null;                 // what the server should have
  let sending = false;
  let work = Promise.resolve();    // the changes, one after the other
  let retry = 0;
  const seen = new Set();          // a change sent twice (a cut line) is done once
  const know = (next) => { ai = next; heard(); };
  const become = (s) => { if (s !== state) { state = s; moved(); if (s !== 'on') know({ ai: 'away', asked: null }); } };

  async function send() {
    if (sending || !code || !last) return;
    sending = true;
    while (last) {
      const what = last;
      last = null;
      try { await post(code, 'proof', what); } catch { last ??= what; break; }      // sent again when the line is back
    }
    sending = false;
  }
  function open() {
    clearTimeout(retry);
    stream?.close();
    const mine = code;
    stream = new EventSource(at(`link/${mine}/events`));
    stream.onopen = () => { become('on'); send(); };
    stream.onerror = () => { become('waiting'); if (stream.readyState === EventSource.CLOSED) retry = setTimeout(() => { if (code === mine) open(); }, 10_000); };
    stream.addEventListener('ai', (e) => know(JSON.parse(e.data)));
    stream.onmessage = (e) => {
      const change = JSON.parse(e.data);
      work = work.then(async () => {
        if (!seen.has(change.id)) { seen.add(change.id); await receive(change); }
        await post(mine, 'taken', { id: change.id });
      }).catch((error) => { seen.delete(change.id); console.error(error); });
    };
  }
  const start = (next) => { code = next; write(code); seen.clear(); state = 'waiting'; open(); moved(); };
  const stop = () => { const old = code; clearTimeout(retry); stream?.close(); stream = null; code = null; last = null; write(null); become('off'); if (old) post(old, 'end').catch(() => {}); };
  if (code) { state = 'waiting'; open(); }

  return {
    available: () => fetch(at('link/here')).then((r) => r.ok && r.headers.get('content-type') === 'application/json').catch(() => false),
    get state() { return state; },
    get address() { return code && at(`mcp/${code}`); },
    turnOn() { start(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')); },
    /** An address made on another device. False when it is not one. */
    use(address) { const m = PATTERN.exec(address.trim()); if (m) start(m[1]); return Boolean(m); },
    renew() { stop(); this.turnOn(); },
    turnOff: stop,
    get ai() { return ai; },
    /** What the person wants of their AI, with the proof as it is now. */
    async ask(kind, proof, lang) { const r = await post(code, 'ask', { kind, proof, lang }); if (!r.ok) throw new Error(`refused: ${r.status}`); },
    /** The proof on the page, or null when none is open. */
    show(proof, lang) { if (code) { last = { proof, lang }; send(); } },
  };
}
