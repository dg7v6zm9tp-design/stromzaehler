// Lokaler Speicher (IndexedDB). Ist er gesperrt, etwa in einer Vorschau, läuft die App
// mit einem flüchtigen Speicher weiter und sagt das über `persistent`.
const STORES = ['readings', 'photos', 'tariffs', 'kv'];
let db = null; const mem = Object.fromEntries(STORES.map(s => [s, new Map()]));
export let persistent = false;

const wrap = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

export async function open(name = 'stromzaehler') {
  try {
    const rq = indexedDB.open(name, 1);
    rq.onupgradeneeded = () => STORES.forEach(s => rq.result.createObjectStore(s));
    db = await Promise.race([wrap(rq), new Promise((_, no) => setTimeout(() => no(new Error('Zeitüberschreitung')), 4000))]);
    db.onversionchange = () => db.close();
    persistent = true;
  } catch (e) { console.warn('Kein dauerhafter Speicher:', e); db = null; persistent = false; }
}

export async function get(store, key) { return db ? wrap(db.transaction(store).objectStore(store).get(key)) : mem[store].get(key); }
export async function all(store) { return db ? wrap(db.transaction(store).objectStore(store).getAll()) : [...mem[store].values()]; }
export async function entries(store) {
  if (!db) return [...mem[store]];
  const s = db.transaction(store).objectStore(store), [k, v] = await Promise.all([wrap(s.getAllKeys()), wrap(s.getAll())]);
  return k.map((x, i) => [x, v[i]]);
}

// Mehrere Schreibvorgänge auf einmal: ganz oder gar nicht. ops: [store, key, value | undefined = löschen]
export async function write(ops) {
  if (!db) { for (const [s, k, v] of ops) v === undefined ? mem[s].delete(k) : mem[s].set(k, v); return; }
  if (!ops.length) return;
  const tx = db.transaction([...new Set(ops.map(o => o[0]))], 'readwrite');
  const done = new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error || new Error('Speichern abgebrochen')); });
  for (const [s, k, v] of ops) v === undefined ? tx.objectStore(s).delete(k) : tx.objectStore(s).put(v, k);
  return done;
}
export const put = (s, k, v) => write([[s, k, v]]);
export async function clear() {
  if (!db) { STORES.forEach(s => mem[s].clear()); return; }
  const tx = db.transaction(STORES, 'readwrite'); STORES.forEach(s => tx.objectStore(s).clear());
  return new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
}
