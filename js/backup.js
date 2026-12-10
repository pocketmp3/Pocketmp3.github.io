// Back Up & Restore: saves your playlists, Quick Mix, saved Apple Music links, play counts and look
// to one small file you keep in iCloud Drive / Files. Song files themselves are NOT in the backup
// (they're big) — keep your originals, add them again, then Restore to rebuild everything.
import * as lib from './library.js';

const FORMAT = 'pocketmp3-backup';

const norm = (s) => String(s || '').trim().toLowerCase();
const fileKey = (t) => `${norm(t.fileName)}|${t.size || 0}`;
const tagKey = (t) => `${norm(t.title)}|${norm(t.artist)}|${norm(t.album)}`;

export function makeBackup(settings) {
  const tracks = lib.allTracks().map((t) => ({
    id: t.id, fileName: t.fileName, size: t.size, title: t.title, artist: t.artist, album: t.album,
    duration: Math.round(t.duration || 0), plays: t.plays || 0, lastPlayed: t.lastPlayed || 0, added: t.added || 0
  }));
  const quick = lib.playlist(lib.QUICK_MIX);
  return {
    format: FORMAT,
    version: 1,
    created: new Date().toISOString(),
    counts: { songs: tracks.length, playlists: lib.playlists().length },
    tracks,
    playlists: lib.playlists().map((p) => ({ name: p.name, trackIds: p.trackIds, created: p.created })),
    quickMix: quick ? quick.trackIds : [],
    links: lib.links().map(({ id, ...rest }) => rest),
    settings: { theme: settings.theme, custom: settings.custom, click: settings.click, alarm: settings.alarm }
  };
}

export function backupFileName(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `PocketMP3-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
}

/** Saves the backup file: share sheet on phones ("Save to Files"), download on computers. */
export async function saveBackupFile(data) {
  const text = JSON.stringify(data, null, 1);
  const name = backupFileName();
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && /iP(hone|ad|od)|Android/.test(navigator.userAgent)) {
    try {
      await navigator.share({ files: [file], title: 'PocketMP3 backup' });
      return 'shared';
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled';
      // fall through to a normal download
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}

export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('That file isn’t a PocketMP3 backup.'); }
  if (!data || data.format !== FORMAT || !Array.isArray(data.tracks)) throw new Error('That file isn’t a PocketMP3 backup.');
  return data;
}

/**
 * Restores a backup into the current library. Songs are matched by file name + size, then by
 * title/artist/album. Playlists with the same name are replaced; others are created. Safe to repeat.
 * Returns a summary of what happened.
 */
export async function restoreBackup(data, applySettings) {
  const current = lib.allTracks();
  const byFile = new Map(current.map((t) => [fileKey(t), t]));
  const byTags = new Map(current.map((t) => [tagKey(t), t]));
  const idMap = new Map();
  const missing = [];
  for (const old of data.tracks) {
    const match = byFile.get(fileKey(old)) || byTags.get(tagKey(old));
    if (match) idMap.set(old.id, match.id);
    else missing.push(old);
  }
  // Play counts: keep whichever is higher.
  for (const old of data.tracks) {
    const id = idMap.get(old.id);
    const t = id && lib.track(id);
    if (t && (old.plays || 0) > (t.plays || 0)) await lib.updateTrack(id, { plays: old.plays, lastPlayed: Math.max(old.lastPlayed || 0, t.lastPlayed || 0) });
  }
  const mapIds = (ids) => (ids || []).map((x) => idMap.get(x)).filter(Boolean);

  let playlists = 0;
  for (const p of data.playlists || []) {
    const ids = mapIds(p.trackIds);
    const existing = lib.playlists().find((x) => norm(x.name) === norm(p.name));
    await lib.setPlaylist({ id: existing?.id, name: p.name, trackIds: ids, created: existing?.created || p.created });
    playlists++;
  }
  const quick = mapIds(data.quickMix);
  if (quick.length) await lib.setPlaylist({ id: lib.QUICK_MIX, name: 'Quick Mix', trackIds: quick, created: 0 });

  let links = 0;
  for (const l of data.links || []) {
    if (l && typeof l.embed === 'string' && l.embed.startsWith('https://embed.music.apple.com/')) { await lib.addLink(l); links++; }
  }
  if (data.settings && applySettings) applySettings(data.settings);

  return {
    matched: idMap.size,
    total: data.tracks.length,
    missing: missing.map((t) => `${t.title} — ${t.artist}`),
    playlists,
    links,
    created: data.created
  };
}
