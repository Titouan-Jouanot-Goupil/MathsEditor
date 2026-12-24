// Updates data/sharetools.json, the copy of the ShareTools map: npm run sharetools -- <address or file of graph.json>
import { readFile, writeFile } from 'node:fs/promises';

const from = process.argv[2];
if (!from) { console.error('usage: npm run sharetools -- https://…/graph.json (or a file)'); process.exit(2); }
let text;
if (/^https?:/.test(from)) {
  const r = await fetch(from);
  if (!r.ok) throw new Error(`${from} answered ${r.status}`);
  text = await r.text();
} else text = await readFile(from, 'utf8');
const { licence, nodes, tools } = JSON.parse(text);
if (!licence || !nodes?.length || !tools?.length) throw new Error('this is not a ShareTools graph.json');
await writeFile('data/sharetools.json', `${JSON.stringify({ licence, nodes, tools })}\n`);
console.log(`${nodes.length} results, ${tools.length} tools`);
