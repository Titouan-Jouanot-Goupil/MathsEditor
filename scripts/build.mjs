// The site is the files of src/ with KaTeX and the copy of ShareTools: out/ works on any static host, under any path.
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('out', { recursive: true, force: true });
await mkdir('out/katex', { recursive: true });
await cp('src', 'out', { recursive: true });
await cp('data/sharetools.json', 'out/sharetools.json');
for (const f of ['katex.min.js', 'katex.min.css']) await cp(`node_modules/katex/dist/${f}`, `out/katex/${f}`);
await cp('node_modules/katex/dist/fonts', 'out/katex/fonts', { recursive: true, filter: (f) => !/\.(ttf|woff)$/.test(f) });
console.log('built out/');
