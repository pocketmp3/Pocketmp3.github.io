// Free 30-second song previews and Apple Music catalog search (no sign-in needed).

/**
 * Asks Apple's free iTunes Search service. Tries a normal request first; if the browser blocks it
 * (Apple doesn't always allow other websites to read it directly), falls back to the older
 * "JSONP" method that Apple supports for websites.
 */
let jsonpCount = 0;
function jsonp(url, timeout = 10000) {
  return new Promise((resolve, reject) => {
    const name = `__pdItunes${Date.now().toString(36)}${jsonpCount++}`;
    const s = document.createElement('script');
    const done = (fn, v) => { clearTimeout(timer); delete window[name]; s.remove(); fn(v); };
    const timer = setTimeout(() => done(reject, new Error('Search timed out')), timeout);
    window[name] = (data) => done(resolve, data);
    s.src = `${url}&callback=${name}`;
    s.onerror = () => done(reject, new Error('Search failed'));
    document.head.append(s);
  });
}

// Records why a search failed (shown on screen to help fix problems).
const problems = [];
if (typeof document !== 'undefined') {
  document.addEventListener('securitypolicyviolation', (e) => {
    if (String(e.blockedURI).includes('apple')) problems.push(`policy ${e.violatedDirective} blocked ${e.blockedURI}`);
  });
}

let useJsonp = false;
export async function itunesSearch(params, { signal } = {}) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams(params)}`;
  if (!useJsonp) {
    // On iPhones, Apple redirects background requests to the Music app (musics://), which websites
    // can't follow. Asking for a web page ("text/html") like a normal link avoids that redirect.
    const tries = [
      { name: 'page-style', headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } },
      { name: 'direct', headers: {} }
    ];
    for (const t of tries) {
      try {
        const res = await fetch(url, { signal, credentials: 'omit', headers: t.headers });
        if (res.ok) {
          const text = await res.text();
          return JSON.parse(text.trim());
        }
        problems.push(`${t.name}: status ${res.status}`);
      } catch (err) {
        if (err.name === 'AbortError') throw err;
        problems.push(`${t.name}: ${err.name} ${err.message}`);
      }
    }
    useJsonp = true;
  }
  try {
    return await jsonp(url);
  } catch (err) {
    const detail = [...new Set(problems)].slice(-3).join(' | ');
    problems.length = 0;
    useJsonp = false; // try the direct way again next time
    throw new Error(`${err.message}${detail ? ` (${detail})` : ''} [${navigator.onLine ? 'online' : 'offline'}]`);
  }
}

function country() { return (navigator.language || 'en-US').split('-')[1] || 'US'; }

/** Free 30-second previews from the iTunes Search API. */
export async function searchPreviews(term, { signal } = {}) {
  const data = await itunesSearch({ term, media: 'music', entity: 'song', limit: '40', country: country() }, { signal });
  return (data.results || []).filter((r) => r.previewUrl).map((r) => ({
    kind: 'preview',
    title: r.trackName || 'Untitled',
    artist: r.artistName || '',
    album: r.collectionName || '',
    art: (r.artworkUrl100 || '').replace(/100x100bb/, '600x600bb'),
    url: r.previewUrl,
    link: r.trackViewUrl || '',
    genre: r.primaryGenreName || '',
    year: (r.releaseDate || '').slice(0, 4)
  }));
}

/* ---------- Apple Music's free embedded player ---------- */

/**
 * Turns an Apple Music link (from Share → Copy Link) into Apple's official embed player address.
 * Returns null if it isn't an Apple Music song, album or playlist link.
 */
export function appleEmbed(raw) {
  let url;
  try { url = new URL(String(raw).trim()); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (!/^(music|embed\.music|itunes)\.apple\.com$/.test(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // e.g. /us/album/name/123 or /us/playlist/name/pl.abc or /us/song/name/123
  const kindIdx = parts.findIndex((p) => ['album', 'playlist', 'song', 'station', 'music-video'].includes(p));
  if (kindIdx < 0) return null;
  const kind = parts[kindIdx];
  const id = parts[parts.length - 1];
  if (!id || !/^(\d+|pl\.[\w-]+|ra\.[\w-]+)$/.test(id)) return null;
  const sf = /^[a-z]{2}$/.test(parts[0]) ? parts[0] : 'us';
  const song = url.searchParams.get('i');
  const path = parts.slice(kindIdx).map(encodeURIComponent).join('/');
  const qs = song && /^\d+$/.test(song) ? `?i=${song}` : '';
  const isSong = kind === 'song' || !!qs;
  const name = decodeURIComponent(parts[kindIdx + 1] && parts.length - kindIdx > 2 ? parts[kindIdx + 1] : kind).replace(/-/g, ' ');
  return {
    kind: isSong ? 'song' : kind,
    name,
    url: `https://music.apple.com/${sf}/${path}${qs}`,
    embed: `https://embed.music.apple.com/${sf}/${path}${qs}`
  };
}

/** Searches Apple Music's catalog (free, no sign-in) for songs and albums that can open in the embedded player. */
export async function searchCatalog(term, { signal } = {}) {
  const get = async (entity, limit) => ((await itunesSearch({ term, media: 'music', entity, limit: String(limit), country: country() }, { signal })).results || []);
  const songs = await get('song', 30);
  const albums = await get('album', 15).catch(() => []);
  const art = (r) => (r.artworkUrl100 || '').replace(/100x100bb/, '300x300bb');
  return {
    songs: songs.map((r) => ({
      title: r.trackName || 'Untitled', artist: r.artistName || '', album: r.collectionName || '', art: art(r),
      duration: (r.trackTimeMillis || 0) / 1000,
      link: appleEmbed(r.trackViewUrl || ''),
      preview: r.previewUrl ? { kind: 'preview', title: r.trackName || 'Untitled', artist: r.artistName || '', album: r.collectionName || '', art: art(r).replace('300x300', '600x600'), url: r.previewUrl, link: r.trackViewUrl || '' } : null
    })).filter((s) => s.link),
    albums: albums.map((r) => ({
      title: r.collectionName || 'Untitled', artist: r.artistName || '', art: art(r), year: (r.releaseDate || '').slice(0, 4),
      link: appleEmbed(r.collectionViewUrl || '')
    })).filter((a) => a.link)
  };
}
