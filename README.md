# MathsEditor

Prove a result with your own AI, one step each, in French or English. Built to work with [ShareTools](https://github.com/Titouan-Jouanot-Goupil/sharetools), a map of mathematics whose links are the tricks of the proofs.

- **The statement**: typed, or a photo that your AI reads. Formulas in LaTeX, shown as you type; white board or black board.
- **The proof**: you and your AI add steps in turn, or it gives you a hint.
- **The check**: a separate conversation judges every step: right, to justify, or wrong. An error gets a hint, then a clearer one, never the correction. Changing a step cancels its verdict and those after it.
- **The end**: tools, tricks, intuition and advice; the theorem goes to your bank, and to your graph with the ShareTools results it rests on.

A checked proof is marked "checked by an AI only": it is neither reviewed nor formally proved.

## Your AI

The site has no AI and no account. There are two ways to bring yours:

- **The link**: your AI reads the proof that is open and writes on it itself. On the page, **Link your AI** gives you a secret address; add it once to Claude (Settings, Connectors, Add custom connector; the free plan allows one) or to another AI that accepts a remote MCP server. Then say once "With MathsEditor, stay with me: wait for my requests and answer on the page": from then on, the buttons of the page (a hint, the next step, a check) go straight to it, and its answer appears there. A site cannot start a message in someone's AI, so the AI waits with a tool (`wait_for_request`, 200 s at a time, as claude.ai cuts a call at 240 s); after about 20 minutes with no click it stops, to spare their allowance, and "continue" in the chat starts it again. The site must be on a public https address: AIs connect from the internet.
- **Copy and paste**: the page prepares a text for your AI and reads the answer you paste back. Works with any AI.

## Your data

Everything stays in your browser (IndexedDB). Clearing the browser's data erases it: use **Save a backup**.

With the link on, a copy of the open proof (its photo too) goes to this site's server, which shows it to the AI that has your address. It is in memory only, never written or logged, and forgotten an hour after you leave. The address is a 256-bit secret: whoever has it can read and extend the open proof, and nothing else. **Change the address** cancels it. `LINK=false` in `.env` removes the link from the site.

## Run it

```
cp .env.example .env
docker compose up -d --build        # http://127.0.0.1:3050/
```

Behind nginx with HTTPS, under any path (the last `/` of `proxy_pass` matters):

```
location /maths/ {
    proxy_pass http://127.0.0.1:3050/;
    proxy_set_header Host $host;
    proxy_read_timeout 1h;          # the page keeps a line open while an AI is linked
    client_max_body_size 4m;        # a photo of the statement
    access_log off;                 # the address of the link is a secret
}
```

`npm run build` also makes `out/` for any static host, without the link.

## Licences

- **Code**: [MIT](LICENSE).
- **`data/sharetools.json`**, a copy of the ShareTools map: [CC BY-SA 4.0](LICENSE-CONTENT), by the ShareTools contributors.

KaTeX is under its own MIT licence.

## Files

- `src/`: the site, plain JavaScript modules. `proof.js` (steps and verdicts), `ai.js` (the texts for the AI and the reading of its answers), `graph.js`, `backup.js`, `store.js` (IndexedDB), `text.js` (KaTeX), `link.js` and `tools.js` (the link: the page's side, the AI's tools), `texts.js` (French and English), `app.js` (the pages)
- `server/`: serves the site; `link.mjs` is the link (Model Context Protocol, versions 2025-03-26 to 2026-07-28)
- `data/sharetools.json`: a copy of the ShareTools map (CC BY-SA 4.0). Update it with `npm run sharetools -- <address of graph.json>`
- `npm test`, `npm run build`, `npm start` (serves `out/`)

The answers of the AI use lines starting with `@@`, not JSON: LaTeX is full of backslashes, which JSON breaks.
