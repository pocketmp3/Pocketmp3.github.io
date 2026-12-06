// Free 30-second song previews (no sign-in needed).

/** Free 30-second previews from the iTunes Search API. */
export async function searchPreviews(term, { signal } = {}) {
  const country = (navigator.language || 'en-US').split('-')[1] || 'US';
  const q = new URLSearchParams({ term, media: 'music', entity: 'song', limit: '40', country });
  const res = await fetch(`https://itunes.apple.com/search?${q}`, { signal, credentials: 'omit' });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const data = await res.json();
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
  const country = (navigator.language || 'en-US').split('-')[1] || 'US';
  const get = async (entity, limit) => {
    const q = new URLSearchParams({ term, media: 'music', entity, limit: String(limit), country });
    const res = await fetch(`https://itunes.apple.com/search?${q}`, { signal, credentials: 'omit' });
    if (!res.ok) throw new Error(`Search failed (${res.status})`);
    return (await res.json()).results || [];
  };
  const [songs, albums] = await Promise.all([get('song', 30), get('album', 15)]);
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
