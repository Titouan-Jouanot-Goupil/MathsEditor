# MathsEditor

Prove a result with your own AI, one step each, in French or English. Built to work with [ShareTools](https://github.com/Titouan-Jouanot-Goupil/sharetools), a map of mathematics whose links are the tricks of the proofs.

- **The statement**: typed, or a photo that your AI reads. Formulas in LaTeX, shown as you type; white board or black board.
- **The proof**: you and your AI add steps in turn, or it gives you a hint.
- **The check**: a separate conversation judges every step: right, to justify, or wrong. An error gets a hint, then a clearer one, never the correction. Changing a step cancels its verdict and those after it.
- **The end**: tools, tricks, intuition and advice; the theorem goes to your bank, and to your graph with the ShareTools results it rests on.

A checked proof is marked "checked by an AI only": it is neither reviewed nor formally proved.

## Your AI

The site has no AI, no account and no server of its own. It prepares a text to copy into your AI (Claude or any other) and reads the answer you paste back. This works with a free account. A direct connection may come later (a connector the user adds in their AI).

## Your data

Everything stays in your browser (IndexedDB); the page's security policy lets it talk to nobody but its own host. Clearing the browser's data erases it: use **Save a backup**.

## Run it

```
cp .env.example .env
docker compose up -d --build        # http://127.0.0.1:3050/
```

Behind nginx, under any path: `location /maths/ { proxy_pass http://127.0.0.1:3050/; }` (the last `/` matters). Use HTTPS: browsers allow the Copy button only there and on localhost. `npm run build` also makes `out/`, for any static host.

## Files

- `src/`: the site, plain JavaScript modules. `proof.js` (steps and verdicts), `ai.js` (the texts for the AI and the reading of its answers), `graph.js`, `backup.js`, `store.js` (IndexedDB), `text.js` (KaTeX), `texts.js` (French and English), `app.js` (the pages)
- `data/sharetools.json`: a copy of the ShareTools map (CC BY-SA 4.0). Update it with `npm run sharetools -- <address of graph.json>`
- `npm test`, `npm run build`, `npm start` (serves `out/`)

The answers of the AI use lines starting with `@@`, not JSON: LaTeX is full of backslashes, which JSON breaks.
