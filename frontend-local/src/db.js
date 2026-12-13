const DB_NAME = 'exam-practice-local';
const STORES = ['banks', 'questions', 'attempts', 'imports', 'settings', 'sessions'];
let opening;
export function openDb() {
  if (!opening) opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { for (const name of STORES) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  return opening;
}
export async function all(store) { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
export async function get(store, id) { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(store).objectStore(store).get(id); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
export async function put(store, value) { const db = await openDb(); return new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).put(value); tx.oncomplete = () => res(value); tx.onerror = () => rej(tx.error); }); }
export async function putMany(store, values) { const db = await openDb(); return new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); for (const v of values) tx.objectStore(store).put(v); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
export async function remove(store, id) { const db = await openDb(); return new Promise((res, rej) => { const tx = db.transaction(store, 'readwrite'); tx.objectStore(store).delete(id); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
export async function clearAll() { const db = await openDb(); return new Promise((res, rej) => { const tx = db.transaction(STORES, 'readwrite'); STORES.forEach(s => tx.objectStore(s).clear()); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
export const id = () => { if (crypto.randomUUID) return crypto.randomUUID(); const bytes=crypto.getRandomValues(new Uint8Array(16)); bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128; const hex=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join(''); return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`; };

export async function removeBankData(bankId) {
  const db = await openDb();
  const stores = ['banks', 'questions', 'attempts', 'imports', 'sessions'];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    tx.objectStore('banks').delete(bankId);
    for (const name of stores.slice(1)) {
      const request = tx.objectStore(name).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.value.bankId === bankId) cursor.delete();
        cursor.continue();
      };
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
