// The music library: songs, albums, artists, genres and playlists, kept in memory and saved in IndexedDB.
import * as db from './db.js';
import { readTags } from './tags.js';

export const QUICK_MIX = 'quickmix';

const state = {
  tracks: new Map(),     // id -> track
  playlists: new Map()   // id -> {id, name, trackIds, created}
};
const artUrls = new Map(); // artId -> objectURL
const listeners = new Set();

export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(); }

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const sortKey = (s) => (s || '').replace(/^(the|a|an)\s+/i, '');
export const byName = (a, b) => collator.compare(sortKey(a), sortKey(b));

export async function load() {
  const [tracks, playlists] = await Promise.all([db.getAll('tracks'), db.getAll('playlists')]);
  await loadLinks().catch(() => {});
  state.tracks = new Map(tracks.map((t) => [t.id, t]));
  state.playlists = new Map(playlists.map((p) => [p.id, p]));
  if (!state.playlists.has(QUICK_MIX)) {
    state.playlists.set(QUICK_MIX, { id: QUICK_MIX, name: 'Quick Mix', trackIds: [], created: 0 });
  }
  emit();
}

export function track(id) { return state.tracks.get(id); }
export function allTracks() {
  return [...state.tracks.values()].sort((a, b) => byName(a.title, b.title) || byName(a.artist, b.artist));
}
export function count() { return state.tracks.size; }

export const albumKey = (t) => `${(t.albumArtist || (t.compilation ? 'Various Artists' : t.artist)).toLowerCase()}\u0001${t.album.toLowerCase()}`;
const albumArtistOf = (t) => t.albumArtist || (t.compilation ? 'Various Artists' : t.artist);

function sortAlbumTracks(list) {
  return list.sort((a, b) => (a.disc - b.disc) || ((a.track || 999) - (b.track || 999)) || byName(a.title, b.title));
}

export function albums(filter) {
  const map = new Map();
  for (const t of state.tracks.values()) {
    if (filter && !filter(t)) continue;
    const k = albumKey(t);
    let a = map.get(k);
    if (!a) {
      a = { key: k, name: t.album, artist: albumArtistOf(t), year: t.year, artId: t.artId, tracks: [] };
      map.set(k, a);
    }
    if (!a.artId && t.artId) a.artId = t.artId;
    a.tracks.push(t);
  }
  const list = [...map.values()];
  list.forEach((a) => sortAlbumTracks(a.tracks));
  return list.sort((a, b) => byName(a.name, b.name) || byName(a.artist, b.artist));
}

export function album(key) { return albums((t) => albumKey(t) === key)[0]; }

export function artists() {
  const map = new Map();
  for (const t of state.tracks.values()) {
    const name = t.artist;
    const k = name.toLowerCase();
    if (!map.has(k)) map.set(k, { name, count: 0 });
    map.get(k).count++;
  }
  return [...map.values()].sort((a, b) => byName(a.name, b.name));
}

export function artistTracks(name) {
  const k = name.toLowerCase();
  return [...state.tracks.values()].filter((t) => t.artist.toLowerCase() === k)
    .sort((a, b) => byName(a.album, b.album) || (a.disc - b.disc) || ((a.track || 999) - (b.track || 999)));
}

export function artistAlbums(name) {
  const k = name.toLowerCase();
  return albums((t) => t.artist.toLowerCase() === k);
}

export function genres() {
  const map = new Map();
  for (const t of state.tracks.values()) {
    const k = t.genre.toLowerCase();
    if (!map.has(k)) map.set(k, { name: t.genre, count: 0 });
    map.get(k).count++;
  }
  return [...map.values()].sort((a, b) => byName(a.name, b.name));
}

export function genreTracks(name) {
  const k = name.toLowerCase();
  return allTracks().filter((t) => t.genre.toLowerCase() === k);
}

export function recentlyAdded(limit = 50) {
  return [...state.tracks.values()].sort((a, b) => b.added - a.added).slice(0, limit);
}
export function mostPlayed(limit = 25) {
  return [...state.tracks.values()].filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays).slice(0, limit);
}

export function search(q) {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  return allTracks().filter((t) => `${t.title} ${t.artist} ${t.album} ${t.genre}`.toLowerCase().includes(s));
}

/* ---------- Album art ---------- */
export async function artUrl(artId) {
  if (!artId) return '';
  if (artUrls.has(artId)) return artUrls.get(artId);
  const blob = await db.get('art', artId);
  const url = blob ? URL.createObjectURL(blob) : '';
  artUrls.set(artId, url);
  return url;
}
export function artUrlSync(artId) { return artUrls.get(artId) || ''; }

async function hashBytes(bytes) {
  // Short fingerprint so albums sharing the same cover only store it once.
  if (crypto.subtle) {
    const d = await crypto.subtle.digest('SHA-1', bytes);
    return [...new Uint8Array(d)].slice(0, 10).map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i += 7) h = Math.imul(h ^ bytes[i], 16777619);
  return `${(h >>> 0).toString(16)}-${bytes.length}`;
}

/* ---------- Import ---------- */
const AUDIO_EXT = /\.(mp3|m4a|m4b|aac|mp4|flac|wav|ogg|oga|opus|aif|aiff|caf|webm|weba)$/i;

function probeDuration(blob) {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(blob);
    let done = false;
    const finish = (d) => {
      if (done) return;
      done = true;
      a.removeAttribute('src');
      a.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(d) ? d : 0);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => finish(a.duration);
    a.onerror = () => finish(0);
    setTimeout(() => finish(0), 6000);
    a.src = url;
  });
}

export function canPlay(file) {
  const a = document.createElement('audio');
  if (file.type && a.canPlayType(file.type)) return true;
  const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  const guess = { mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', aac: 'audio/aac', mp4: 'audio/mp4', flac: 'audio/flac',
    wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', aif: 'audio/aiff', aiff: 'audio/aiff',
    caf: 'audio/x-caf', webm: 'audio/webm', weba: 'audio/webm' }[ext];
  return !!(guess && a.canPlayType(guess));
}

/**
 * Imports audio files. Calls onProgress({done,total,current}) as it goes.
 * Returns {added, skipped, unsupported}.
 */
export async function importFiles(fileList, onProgress = () => {}) {
  const files = [...fileList].filter((f) => f.type.startsWith('audio/') || AUDIO_EXT.test(f.name));
  const result = { added: 0, skipped: 0, unsupported: 0, ignored: fileList.length - files.length };
  const existing = new Set([...state.tracks.values()].map((t) => `${t.fileName}|${t.size}`));
  let i = 0;
  for (const file of files) {
    onProgress({ done: i, total: files.length, current: file.name });
    i++;
    if (existing.has(`${file.name}|${file.size}`)) { result.skipped++; continue; }
    if (!canPlay(file)) { result.unsupported++; continue; }
    const tags = await readTags(file, file.name);
    let artId = '';
    let artBlob = null;
    if (tags.picture) {
      artId = 'a' + (await hashBytes(tags.picture.data));
      if (!(await db.get('art', artId))) artBlob = new Blob([tags.picture.data], { type: tags.picture.mime });
    }
    const duration = tags.duration || (await probeDuration(file));
    const id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const t = {
      id, title: tags.title, artist: tags.artist, album: tags.album, albumArtist: tags.albumArtist,
      genre: tags.genre, year: tags.year, track: tags.track, disc: tags.disc, compilation: tags.compilation,
      duration, artId, fileName: file.name, size: file.size, type: file.type || '', added: Date.now(), plays: 0
    };
    const blob = file.slice(0, file.size, file.type || 'audio/mpeg');
    await db.saveTrack(t, blob, artId, artBlob);
    state.tracks.set(id, t);
    existing.add(`${file.name}|${file.size}`);
    result.added++;
  }
  onProgress({ done: files.length, total: files.length, current: '' });
  if (result.added) { db.requestPersistence(); emit(); }
  return result;
}

export async function fileBlob(id) { return db.get('files', id); }

export async function updateTrack(id, patch) {
  const t = state.tracks.get(id);
  if (!t) return;
  Object.assign(t, patch);
  await db.put('tracks', t);
}

export async function removeTrack(id) {
  await db.removeTrack(id);
  state.tracks.delete(id);
  for (const p of state.playlists.values()) {
    if (p.trackIds.includes(id)) {
      p.trackIds = p.trackIds.filter((x) => x !== id);
      await savePlaylist(p);
    }
  }
  emit();
}

export async function wipe() {
  await db.wipeLibrary();
  for (const url of artUrls.values()) if (url) URL.revokeObjectURL(url);
  artUrls.clear();
  state.tracks.clear();
  state.playlists = new Map([[QUICK_MIX, { id: QUICK_MIX, name: 'Quick Mix', trackIds: [], created: 0 }]]);
  emit();
}

/* ---------- Playlists ---------- */
export function playlists() {
  return [...state.playlists.values()].filter((p) => p.id !== QUICK_MIX).sort((a, b) => byName(a.name, b.name));
}
export function playlist(id) { return state.playlists.get(id); }
export function playlistTracks(id) {
  const p = state.playlists.get(id);
  return p ? p.trackIds.map((x) => state.tracks.get(x)).filter(Boolean) : [];
}
async function savePlaylist(p) { state.playlists.set(p.id, p); await db.put('playlists', p); }

export async function createPlaylist(name, trackIds = []) {
  const p = { id: 'p' + Date.now().toString(36), name: name.trim() || 'New Playlist', trackIds: [...trackIds], created: Date.now() };
  await savePlaylist(p);
  emit();
  return p;
}
export async function addToPlaylist(id, trackIds) {
  const p = state.playlists.get(id);
  if (!p) return;
  p.trackIds.push(...trackIds);
  await savePlaylist(p);
  emit();
}
export async function removeFromPlaylist(id, index) {
  const p = state.playlists.get(id);
  if (!p) return;
  p.trackIds.splice(index, 1);
  await savePlaylist(p);
  emit();
}
/** Moves a song inside a playlist from one position to another. */
export async function moveInPlaylist(id, from, to) {
  const p = state.playlists.get(id);
  if (!p || from === to || from < 0 || to < 0 || from >= p.trackIds.length || to >= p.trackIds.length) return;
  const [x] = p.trackIds.splice(from, 1);
  p.trackIds.splice(to, 0, x);
  await savePlaylist(p);
  emit();
}
/** Album art ids for a playlist cover (up to 4 different covers). */
export function playlistArt(id) {
  const seen = [];
  for (const t of playlistTracks(id)) {
    if (t.artId && !seen.includes(t.artId)) seen.push(t.artId);
    if (seen.length === 4) break;
  }
  return seen;
}
export async function clearPlaylist(id) {
  const p = state.playlists.get(id);
  if (!p) return;
  p.trackIds = [];
  await savePlaylist(p);
  emit();
}
export async function deletePlaylist(id) {
  if (id === QUICK_MIX) return clearPlaylist(id);
  state.playlists.delete(id);
  await db.del('playlists', id);
  emit();
}

/* ---------- Saved Apple Music links (for the free embedded player) ---------- */
const savedLinks = new Map();
export async function loadLinks() {
  const all = await db.getAll('links');
  savedLinks.clear();
  for (const l of all) if (l.embed && l.embed.startsWith('https://embed.music.apple.com/')) savedLinks.set(l.id, l);
}
export function links() { return [...savedLinks.values()].sort((a, b) => b.added - a.added); }
export async function addLink(link) {
  const existing = links().find((l) => l.embed === link.embed);
  if (existing) return existing;
  const l = { id: 'l' + Date.now().toString(36), added: Date.now(), ...link };
  savedLinks.set(l.id, l);
  await db.put('links', l);
  emit();
  return l;
}
export async function removeLink(id) {
  savedLinks.delete(id);
  await db.del('links', id);
  emit();
}

/* ---------- Backup support ---------- */
/** Replaces a playlist's songs (used by Restore). Creates the playlist if needed. */
export async function setPlaylist({ id, name, trackIds, created }) {
  const p = { id: id || 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, trackIds: [...trackIds], created: created || Date.now() };
  await savePlaylist(p);
  emit();
  return p;
}
