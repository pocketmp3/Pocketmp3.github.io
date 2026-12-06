// Tiny IndexedDB wrapper. Everything is stored only in this browser on this device.
const DB_NAME = 'pocketmp3';
const DB_VERSION = 1;
const STORES = {
  tracks: { keyPath: 'id' },   // song info (no audio)
  files: {},                   // id -> audio Blob
  art: {},                     // artId -> image Blob
  playlists: { keyPath: 'id' },
  links: { keyPath: 'id' }     // saved streaming links
};

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, opts] of Object.entries(STORES)) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, opts.keyPath ? { keyPath: opts.keyPath } : undefined);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Database is blocked by another tab.'));
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode = 'readonly') {
  const db = await openDb();
  return db.transaction(store, mode).objectStore(store);
}

export async function get(store, key) { return wrap((await tx(store)).get(key)); }
export async function getAll(store) { return wrap((await tx(store)).getAll()); }
export async function put(store, value, key) {
  const s = await tx(store, 'readwrite');
  return wrap(key === undefined ? s.put(value) : s.put(value, key));
}
export async function del(store, key) { return wrap((await tx(store, 'readwrite')).delete(key)); }
export async function clear(store) { return wrap((await tx(store, 'readwrite')).clear()); }

/** Saves a song's audio, info and art in a single transaction so a half-saved song can't happen. */
export async function saveTrack(track, fileBlob, artId, artBlob) {
  const db = await openDb();
  const stores = artBlob ? ['tracks', 'files', 'art'] : ['tracks', 'files'];
  const t = db.transaction(stores, 'readwrite');
  t.objectStore('files').put(fileBlob, track.id);
  t.objectStore('tracks').put(track);
  if (artBlob) t.objectStore('art').put(artBlob, artId);
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Save aborted'));
  });
}

export async function removeTrack(id) {
  const db = await openDb();
  const t = db.transaction(['tracks', 'files'], 'readwrite');
  t.objectStore('tracks').delete(id);
  t.objectStore('files').delete(id);
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

export async function wipeLibrary() {
  for (const s of ['tracks', 'files', 'art', 'playlists']) await clear(s);
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      return await navigator.storage.persist();
    }
    return true;
  } catch { return false; }
}

export async function storageEstimate() {
  try { return await navigator.storage.estimate(); } catch { return null; }
}
