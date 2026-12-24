// Everything the user writes stays in this browser (IndexedDB). Nothing is sent anywhere.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('maths-editor', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('proofs', { keyPath: 'id' }); r.result.createObjectStore('theorems', { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
let base;
async function run(names, mode, work) {
  base ??= open();
  const tx = (await base).transaction(names, mode);
  const done = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(tx.error); });
  const request = work(tx);
  await done;
  return request?.result;
}
export const list = (name) => run([name], 'readonly', (tx) => tx.objectStore(name).getAll());
export const get = (name, id) => run([name], 'readonly', (tx) => tx.objectStore(name).get(id));
export const put = (name, value) => run([name], 'readwrite', (tx) => tx.objectStore(name).put(value));
export const remove = (name, id) => run([name], 'readwrite', (tx) => tx.objectStore(name).delete(id));
/** All or nothing. */
export const putAll = ({ proofs, theorems }) => run(['proofs', 'theorems'], 'readwrite', (tx) => {
  for (const p of proofs) tx.objectStore('proofs').put(p);
  for (const t of theorems) tx.objectStore('theorems').put(t);
});
