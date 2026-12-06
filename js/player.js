// Plays songs: queue, shuffle, repeat, lock-screen controls (Media Session).
import * as lib from './library.js';
import * as apple from './apple.js';

const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');

const listeners = new Set();
const SAVE_KEY = 'pd.player';

export const state = {
  queue: [],        // items: {kind:'local', id} | {kind:'preview', ...} | {kind:'apple', playId, ...}
  order: [],        // play order (indexes into queue)
  pos: -1,          // position in order
  shuffle: 'off',   // off | songs | albums
  repeat: 'off',    // off | one | all
  playing: false,
  current: null,    // resolved info of the current item
  error: ''
};

let objectUrl = '';
let loadToken = 0;
let countedPlay = false;
let appleLoaded = false; // has the current Apple Music song been handed to MusicKit yet?
let pendingStart = 0;
let endedFor = null;
const isApple = () => state.current?.kind === 'apple';

export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind) { for (const fn of listeners) fn(kind); }

export const el = audio;
export function time() {
  if (isApple()) {
    const a = apple.time();
    return appleLoaded ? { t: a.t, d: a.d || state.current.duration || 0 } : { t: pendingStart, d: state.current.duration || 0 };
  }
  return { t: audio.currentTime || 0, d: Number.isFinite(audio.duration) ? audio.duration : (state.current?.duration || 0) };
}

/* Volume: iPhones don't let websites change volume (hardware buttons only). */
export const volumeSupported = (() => {
  const a = new Audio();
  try { a.volume = 0.5; } catch { return false; }
  return a.volume === 0.5;
})();

function shuffled(n, first) {
  const arr = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (first != null) {
    const k = arr.indexOf(first);
    [arr[0], arr[k]] = [arr[k], arr[0]];
  }
  return arr;
}

function albumShuffledOrder(queue, first) {
  // Keep each album's songs together but shuffle the album order.
  const groups = new Map();
  queue.forEach((item, i) => {
    const t = item.kind === 'local' ? lib.track(item.id) : null;
    const k = t ? lib.albumKey(t) : 'x' + i;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  const g = [...groups.values()];
  const go = shuffled(g.length, first != null ? g.findIndex((x) => x.includes(first)) : null);
  return go.flatMap((gi) => g[gi]);
}

function buildOrder(startIndex, mode = state.shuffle) {
  const n = state.queue.length;
  if (mode === 'songs') state.order = shuffled(n, startIndex);
  else if (mode === 'albums') state.order = albumShuffledOrder(state.queue, startIndex);
  else state.order = [...Array(n).keys()];
  state.pos = Math.max(0, state.order.indexOf(startIndex ?? 0));
}

/**
 * Plays a list of items. items = array of track ids or preview objects.
 * opts.shuffle = 'songs' | 'albums' shuffles this list once without changing the Shuffle setting.
 */
export async function playList(items, startIndex = 0, { shuffle } = {}) {
  state.queue = items.map((x) => (typeof x === 'string' ? { kind: 'local', id: x } : x));
  if (!state.queue.length) return;
  const start = startIndex == null ? Math.floor(Math.random() * state.queue.length) : startIndex;
  buildOrder(start, shuffle || state.shuffle);
  await loadCurrent(true);
}

export function currentItem() { return state.queue[state.order[state.pos]] || null; }

export function upNext() { return state.order.slice(state.pos + 1).map((i) => state.queue[i]); }

export function playNext(trackIds) {
  if (!state.queue.length) return playList(trackIds, 0);
  const base = state.queue.length;
  state.queue.push(...trackIds.map((id) => ({ kind: 'local', id })));
  state.order.splice(state.pos + 1, 0, ...trackIds.map((_, i) => base + i));
  save();
  emit('queue');
}

export function addToQueueEnd(trackIds) {
  if (!state.queue.length) return playList(trackIds, 0);
  const base = state.queue.length;
  state.queue.push(...trackIds.map((id) => ({ kind: 'local', id })));
  state.order.push(...trackIds.map((_, i) => base + i));
  save();
  emit('queue');
}

async function resolve(item) {
  if (!item) return null;
  if (item.kind === 'preview') {
    return { ...item, src: item.url, artUrl: item.art || '', duration: 30 };
  }
  if (item.kind === 'apple') return { ...item, artUrl: item.art || '' };
  const t = lib.track(item.id);
  if (!t) return null;
  const blob = await lib.fileBlob(t.id);
  if (!blob) return null;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = URL.createObjectURL(blob);
  const artUrl = await lib.artUrl(t.artId);
  return { kind: 'local', id: t.id, title: t.title, artist: t.artist, album: t.album, artId: t.artId, artUrl, src: objectUrl, duration: t.duration };
}

async function loadCurrent(autoplay, startAt = 0) {
  const token = ++loadToken;
  const info = await resolve(currentItem());
  if (token !== loadToken) return;
  const wasApple = isApple();
  state.current = info;
  state.error = '';
  countedPlay = false;
  appleLoaded = false;
  pendingStart = 0;
  if (wasApple && info?.kind !== 'apple') apple.stop();
  if (info?.kind === 'apple') {
    audio.pause();
    audio.removeAttribute('src');
    pendingStart = startAt || 0;
    updateMediaSession();
    emit('track');
    if (autoplay) await play();
    return;
  }
  if (!info) {
    audio.removeAttribute('src');
    audio.load();
    state.playing = false;
    emit('track');
    return;
  }
  audio.src = info.src;
  if (startAt) {
    const seekOnce = () => { audio.currentTime = startAt; audio.removeEventListener('loadedmetadata', seekOnce); };
    audio.addEventListener('loadedmetadata', seekOnce);
  }
  updateMediaSession();
  emit('track');
  save();
  if (autoplay) await play();
}

export async function play() {
  if (!state.current) {
    if (state.queue.length) return loadCurrent(true);
    return;
  }
  if (isApple()) {
    try {
      if (!appleLoaded) {
        appleLoaded = true;
        endedFor = null;
        await apple.playItem(state.current, pendingStart);
      } else await apple.play();
    } catch (err) {
      console.warn(err);
      appleLoaded = false;
      state.error = apple.isSignedIn() ? 'Apple Music couldn\u2019t play this song' : 'Sign in to Apple Music first';
      emit('error');
    }
    return;
  }
  try {
    await audio.play();
  } catch (err) {
    if (err && err.name !== 'AbortError') {
      state.error = err.name === 'NotAllowedError' ? 'Tap play to start' : 'Can’t play this song';
      emit('error');
    }
  }
}
export function pause() { if (isApple()) apple.pause(); else audio.pause(); }
export function toggle() { if (state.playing) pause(); else play(); }

export async function next(auto = false) {
  if (!state.queue.length) return;
  if (auto && state.repeat === 'one') {
    if (isApple()) { appleLoaded = false; pendingStart = 0; } else audio.currentTime = 0;
    return play();
  }
  if (state.pos + 1 < state.order.length) {
    state.pos++;
  } else if (state.repeat === 'all') {
    if (state.shuffle !== 'off') buildOrder(null);
    state.pos = 0;
  } else if (!auto) {
    return; // last song: stay put
  } else {
    // Reached the end of the list.
    state.playing = false;
    if (isApple()) { appleLoaded = false; pendingStart = 0; } else audio.currentTime = 0;
    emit('state');
    emit('end');
    return;
  }
  await loadCurrent(true);
}

export async function prev() {
  if (!state.queue.length) return;
  if (time().t > 3 || state.pos === 0) {
    seek(0);
    if (!state.playing) play();
    return;
  }
  state.pos--;
  await loadCurrent(true);
}

export function seek(seconds) {
  const { d } = time();
  if (!d) return;
  const t = Math.max(0, Math.min(d - 0.25, seconds));
  if (isApple()) { if (appleLoaded) apple.seek(t); else pendingStart = t; } else audio.currentTime = t;
  emit('time');
}

export function setVolume(v) {
  audio.volume = Math.max(0, Math.min(1, v));
  apple.setVolume(audio.volume);
  try { localStorage.setItem('pd.volume', String(audio.volume)); } catch { /* ignore */ }
  emit('volume');
}

export function setShuffle(mode) {
  state.shuffle = mode;
  if (state.queue.length) {
    const cur = state.order[state.pos];
    buildOrder(cur);
  }
  save();
  emit('mode');
}
export function setRepeat(mode) { state.repeat = mode; save(); emit('mode'); }

/* ---------- Media Session (lock screen / headphones) ---------- */
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const c = state.current;
  if (!c) { navigator.mediaSession.metadata = null; return; }
  const artwork = c.artUrl ? [{ src: c.artUrl, sizes: '512x512' }] : [{ src: new URL('icons/icon-512.png', location.href).href, sizes: '512x512', type: 'image/png' }];
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: c.title, artist: c.artist, album: c.album || '', artwork });
  } catch { /* older browsers */ }
}

function updatePositionState() {
  if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const { t, d } = time();
  if (!d) return;
  try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(t, d), playbackRate: audio.playbackRate || 1 }); } catch { /* ignore */ }
}

if ('mediaSession' in navigator) {
  const set = (a, fn) => { try { navigator.mediaSession.setActionHandler(a, fn); } catch { /* unsupported */ } };
  set('play', () => play());
  set('pause', () => pause());
  set('previoustrack', () => prev());
  set('nexttrack', () => next());
  set('seekto', (d) => { if (d.seekTime != null) seek(d.seekTime); });
}

/* ---------- Apple Music events ---------- */
apple.on((kind) => {
  if (!isApple()) return;
  if (kind === 'play') { state.playing = true; emit('state'); }
  else if (kind === 'pause') { state.playing = false; emit('state'); }
  else if (kind === 'ended') {
    // MusicKit can report the end twice ("ended" then "completed"); only move on once per song.
    if (appleLoaded && endedFor !== state.current) { endedFor = state.current; next(true); }
  }
  else if (kind === 'time') { emit('time'); }
  else if (kind === 'error') { state.error = 'Apple Music couldn\u2019t play this song'; emit('error'); }
});

/* ---------- Audio events ---------- */
audio.addEventListener('play', () => {
  if (isApple()) return; state.playing = true; emit('state'); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'; });
audio.addEventListener('pause', () => {
  if (isApple()) return; state.playing = false; emit('state'); save(); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'; });
audio.addEventListener('ended', () => next(true));
audio.addEventListener('timeupdate', () => {
  emit('time');
  if (!countedPlay && audio.currentTime > 20 && state.current?.kind === 'local') {
    countedPlay = true;
    const t = lib.track(state.current.id);
    if (t) lib.updateTrack(t.id, { plays: (t.plays || 0) + 1, lastPlayed: Date.now() });
  }
});
audio.addEventListener('loadedmetadata', () => {
  updatePositionState();
  const c = state.current;
  if (c?.kind === 'local' && Number.isFinite(audio.duration) && Math.abs((c.duration || 0) - audio.duration) > 1) {
    c.duration = audio.duration;
    lib.updateTrack(c.id, { duration: audio.duration });
  }
  emit('time');
});
audio.addEventListener('seeked', updatePositionState);
audio.addEventListener('error', () => {
  if (!audio.getAttribute('src')) return;
  state.error = 'Can’t play this song';
  emit('error');
});

/* ---------- Save / restore so the last song is waiting next time ---------- */
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    // Local songs are saved by id; Apple Music songs and previews are saved as their small info objects.
    const q = state.queue.length <= 2000 ? state.queue : [];
    const data = {
      shuffle: state.shuffle, repeat: state.repeat,
      queue: q.map((x) => (x.kind === 'local' ? x.id : x)),
      order: q.length ? state.order : [], pos: q.length ? state.pos : -1,
      time: q.length ? time().t : 0
    };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* storage full or blocked */ }
  }, 300);
}
setInterval(() => { if (state.playing) save(); }, 10000);
window.addEventListener('pagehide', save);

export async function restore() {
  try {
    const v = parseFloat(localStorage.getItem('pd.volume'));
    if (volumeSupported && Number.isFinite(v)) audio.volume = v;
    const data = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!data) return;
    state.shuffle = data.shuffle || 'off';
    state.repeat = data.repeat || 'off';
    const items = (data.queue || []).filter((x) => (typeof x === 'string' ? lib.track(x) : x && (x.kind === 'apple' || x.kind === 'preview')));
    if (items.length && items.length === data.queue.length && data.order?.length === items.length) {
      state.queue = items.map((x) => (typeof x === 'string' ? { kind: 'local', id: x } : x));
      state.order = data.order;
      state.pos = Math.min(Math.max(0, data.pos), items.length - 1);
      await loadCurrent(false, data.time || 0);
    }
    emit('mode');
  } catch { /* ignore broken saved state */ }
}

/** Called when the library changes (e.g., songs removed). */
export function pruneMissing() {
  const missing = state.queue.some((q) => q.kind === 'local' && !lib.track(q.id));
  if (!missing) return;
  const curId = currentItem()?.id;
  const keep = state.queue.map((q, i) => (q.kind !== 'local' || lib.track(q.id) ? i : -1)).filter((i) => i >= 0);
  const remap = new Map(keep.map((oldI, newI) => [oldI, newI]));
  state.queue = keep.map((i) => state.queue[i]);
  state.order = state.order.filter((i) => remap.has(i)).map((i) => remap.get(i));
  if (curId && !lib.track(curId)) {
    pause();
    state.current = null;
    state.pos = Math.min(state.pos, state.order.length - 1);
    if (!state.queue.length) { state.pos = -1; audio.removeAttribute('src'); audio.load(); }
    emit('track');
  } else {
    state.pos = Math.max(0, state.order.findIndex((i) => state.queue[i]?.id === curId));
  }
  save();
}
