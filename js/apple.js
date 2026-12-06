// Apple Music: sign in with your own Apple Music subscription and play full songs inside PocketMP3.
// Uses Apple's official MusicKit on the Web.
import config from './config.js';

const SCRIPT = 'https://js-cdn.music.apple.com/musickit/v3/musickit.js';
let music = null;
let loading = null;
const listeners = new Set();

export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(kind, data) { for (const fn of listeners) fn(kind, data); }

export function isSetUp() {
  const c = config.appleMusic;
  return !!(c.developerToken || c.tokenUrl || window.__pdAppleTest);
}

async function developerToken() {
  const c = config.appleMusic;
  if (c.developerToken) return c.developerToken;
  if (c.tokenUrl) {
    const res = await fetch(c.tokenUrl, { credentials: 'omit' });
    if (!res.ok) throw new Error('Could not get Apple Music token');
    const j = await res.json();
    return j.token;
  }
  return window.__pdAppleTest || '';
}

export function load() {
  if (music) return Promise.resolve(music);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const ready = async () => {
      try {
        await window.MusicKit.configure({
          developerToken: await developerToken(),
          app: { name: config.appleMusic.appName, build: config.appleMusic.build }
        });
        music = window.MusicKit.getInstance();
        wire(music);
        resolve(music);
      } catch (err) {
        loading = null;
        reject(err);
      }
    };
    if (window.MusicKit) { ready(); return; }
    document.addEventListener('musickitloaded', ready, { once: true });
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => { loading = null; reject(new Error('Could not load Apple Music')); };
    document.head.append(s);
  });
  return loading;
}

function wire(m) {
  const E = window.MusicKit.Events || {};
  const add = (name, fn) => { if (name) m.addEventListener(name, fn); };
  add(E.playbackStateDidChange || 'playbackStateDidChange', (e) => {
    const S = window.MusicKit.PlaybackStates || {};
    const st = e?.state ?? m.playbackState;
    if (st === S.playing || st === 'playing') emit('play');
    else if (st === S.paused || st === S.stopped || st === 'paused' || st === 'stopped') emit('pause');
    else if (st === S.completed || st === S.ended || st === 'completed' || st === 'ended') emit('ended');
  });
  add(E.playbackTimeDidChange || 'playbackTimeDidChange', () => emit('time'));
  add(E.playbackDurationDidChange || 'playbackDurationDidChange', () => emit('time'));
  add(E.mediaPlaybackError || 'mediaPlaybackError', (e) => emit('error', e));
  add(E.authorizationStatusDidChange || 'authorizationStatusDidChange', () => emit('auth'));
}

export function isSignedIn() { return !!music?.isAuthorized; }

/** Restores an earlier sign-in quietly (MusicKit remembers it). */
export async function resume() {
  if (!isSetUp()) return false;
  try { await load(); emit('auth'); return isSignedIn(); } catch { return false; }
}

export async function signIn() {
  const m = await load();
  await m.authorize();
  emit('auth');
  return m.isAuthorized;
}

export async function signOut() {
  if (!music) return;
  try { await music.stop(); } catch { /* ignore */ }
  await music.unauthorize();
  emit('auth');
}

function storefront() { return music?.storefrontId || music?.storefrontCountryCode || 'us'; }

async function api(path, params = {}) {
  const m = await load();
  const res = await m.api.music(path.replace('{sf}', storefront()), params);
  return res?.data ?? res;
}

function artUrl(art, size = 400) {
  if (!art?.url) return '';
  return art.url.replace('{w}', size).replace('{h}', size).replace('{f}', 'jpg');
}

export function toItem(r) {
  const a = r.attributes || {};
  const pp = a.playParams || {};
  return {
    kind: 'apple',
    id: r.id,
    playId: pp.catalogId || pp.id || r.id,
    library: !!pp.isLibrary || r.type === 'library-songs',
    title: a.name || 'Untitled',
    artist: a.artistName || '',
    album: a.albumName || '',
    art: artUrl(a.artwork),
    duration: (a.durationInMillis || 0) / 1000,
    trackNo: a.trackNumber || 0
  };
}

function toCollection(r) {
  const a = r.attributes || {};
  return { id: r.id, type: r.type, name: a.name || 'Untitled', artist: a.artistName || a.curatorName || '', art: artUrl(a.artwork, 200) };
}

const playable = (r) => r && (r.type === 'songs' || r.type === 'library-songs') && r.attributes?.playParams;

export async function search(term) {
  const d = await api('/v1/catalog/{sf}/search', { term, types: 'songs,albums,playlists', limit: 25 });
  const res = d?.results || {};
  return {
    songs: (res.songs?.data || []).filter(playable).map(toItem),
    albums: (res.albums?.data || []).map(toCollection),
    playlists: (res.playlists?.data || []).map(toCollection)
  };
}

export async function libraryPlaylists() { return ((await api('/v1/me/library/playlists', { limit: 100 }))?.data || []).map(toCollection); }
export async function libraryAlbums() { return ((await api('/v1/me/library/albums', { limit: 100 }))?.data || []).map(toCollection); }
export async function librarySongs() { return ((await api('/v1/me/library/songs', { limit: 100 }))?.data || []).filter(playable).map(toItem); }
export async function recentlyPlayed() { return ((await api('/v1/me/recent/played', { limit: 10 }))?.data || []).map(toCollection); }

/** Songs inside an album or playlist (library or catalog). */
export async function tracksOf(c) {
  const lib = c.type.startsWith('library-');
  const kind = c.type.replace('library-', '');
  const path = lib ? `/v1/me/library/${kind}/${c.id}/tracks` : `/v1/catalog/{sf}/${kind}/${c.id}/tracks`;
  return ((await api(path, { limit: 100 }))?.data || []).filter(playable).map(toItem);
}

/* ---------- Playback (PocketMP3 keeps the queue; MusicKit plays one song at a time) ---------- */
export async function playItem(item, startAt = 0) {
  const m = await load();
  await m.setQueue({ song: item.playId, startPlaying: true });
  if (startAt) { try { await m.seekToTime(startAt); } catch { /* ignore */ } }
}
export async function play() { if (music) await music.play(); }
export function pause() { if (music) music.pause(); }
export async function stop() { if (music) { try { await music.stop(); } catch { /* ignore */ } } }
export function seek(t) { if (music) music.seekToTime(t); }
export function time() { return { t: music?.currentPlaybackTime || 0, d: music?.currentPlaybackDuration || 0 }; }
export function paused() { return !music || !music.isPlaying; }
export function setVolume(v) { if (music) music.volume = v; }
