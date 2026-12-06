// Reads song info (title, artist, album, art...) from audio files, entirely on the device.
// Supports ID3v2/ID3v1 (MP3), MP4 atoms (M4A/AAC/ALAC) and FLAC Vorbis comments.

const GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal',
  'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska',
  'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance',
  'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise', 'Alternative Rock', 'Bass',
  'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
  'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta',
  'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic', 'Rave',
  'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll',
  'Hard Rock'];

async function readBytes(file, start, length) {
  const end = Math.min(file.size, start + length);
  if (start >= end) return new Uint8Array(0);
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

const latin1 = new TextDecoder('latin1');
const utf8 = new TextDecoder('utf-8');

function ascii(b, off, len) {
  let s = '';
  for (let i = 0; i < len && off + i < b.length; i++) s += String.fromCharCode(b[off + i]);
  return s;
}

function u32(b, o) { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
function u24(b, o) { return (b[o] << 16) + (b[o + 1] << 8) + b[o + 2]; }
function u32le(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function syncsafe(b, o) { return (b[o] & 0x7f) * 0x200000 + (b[o + 1] & 0x7f) * 0x4000 + (b[o + 2] & 0x7f) * 0x80 + (b[o + 3] & 0x7f); }

function clean(s) {
  return (s || '').replace(/\u0000+$/g, '').replace(/\u0000/g, ' / ').trim();
}

function decodeUtf16(bytes, bigEndian) {
  let start = 0;
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) { bigEndian = false; start = 2; }
    else if (bytes[0] === 0xfe && bytes[1] === 0xff) { bigEndian = true; start = 2; }
  }
  return new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(bytes.subarray(start, start + ((bytes.length - start) & ~1)));
}

function decodeText(enc, bytes) {
  if (enc === 0) return latin1.decode(bytes);
  if (enc === 1) return decodeUtf16(bytes, false);
  if (enc === 2) return decodeUtf16(bytes, true);
  return utf8.decode(bytes);
}

// Finds the end of a null-terminated string (1 or 2 byte terminator depending on encoding).
function findTerm(bytes, start, enc) {
  if (enc === 1 || enc === 2) {
    for (let i = start; i + 1 < bytes.length; i += 2) if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    return bytes.length;
  }
  for (let i = start; i < bytes.length; i++) if (bytes[i] === 0) return i;
  return bytes.length;
}

function removeUnsync(b) {
  const out = new Uint8Array(b.length);
  let j = 0;
  for (let i = 0; i < b.length; i++) {
    out[j++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0x00) i++;
  }
  return out.subarray(0, j);
}

function genreName(g) {
  if (!g) return '';
  const m = g.match(/^\(?(\d+)\)?$/);
  if (m && GENRES[+m[1]]) return GENRES[+m[1]];
  return g.replace(/^\((\d+)\)/, (_, n) => GENRES[+n] ? '' : '').trim() || g;
}

function parseNum(s) {
  const n = parseInt(String(s || '').split('/')[0], 10);
  return Number.isFinite(n) ? n : 0;
}

/* ---------------- ID3v2 ---------------- */
async function readId3v2(file, info) {
  const head = await readBytes(file, 0, 10);
  if (ascii(head, 0, 3) !== 'ID3') return false;
  const ver = head[3];
  const flags = head[5];
  const size = syncsafe(head, 6);
  let body = await readBytes(file, 10, size);
  if (ver < 4 && (flags & 0x80)) body = removeUnsync(body);
  let pos = 0;
  if (flags & 0x40) { // extended header
    pos = ver === 4 ? syncsafe(body, 0) : u32(body, 0) + 4;
  }
  const idLen = ver === 2 ? 3 : 4;
  const hdrLen = ver === 2 ? 6 : 10;
  while (pos + hdrLen <= body.length) {
    const id = ascii(body, pos, idLen);
    if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
    let fsize;
    if (ver === 2) fsize = u24(body, pos + 3);
    else if (ver === 4) fsize = syncsafe(body, pos + 4);
    else fsize = u32(body, pos + 4);
    const fflags = ver === 2 ? 0 : body[pos + 9];
    let data = body.subarray(pos + hdrLen, pos + hdrLen + fsize);
    pos += hdrLen + fsize;
    if (fsize <= 0) continue;
    if (ver === 4) {
      if (fflags & 0x01) data = data.subarray(4); // data length indicator
      if (fflags & 0x02) data = removeUnsync(data);
      if (fflags & 0x0c) continue; // compressed/encrypted
    }
    handleId3Frame(id, data, info);
  }
  info.tagged = true;
  return true;
}

const ID3_TEXT = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album',
  TPE2: 'albumArtist', TP2: 'albumArtist', TCON: 'genre', TCO: 'genre', TRCK: 'track', TRK: 'track',
  TPOS: 'disc', TPA: 'disc', TYER: 'year', TYE: 'year', TDRC: 'year', TCMP: 'compilation', TCP: 'compilation'
};

function handleId3Frame(id, data, info) {
  const key = ID3_TEXT[id];
  if (key) {
    const text = clean(decodeText(data[0], data.subarray(1)));
    if (text && !info[key]) info[key] = text;
    return;
  }
  if ((id === 'APIC' || id === 'PIC') && !info.picture) {
    const enc = data[0];
    let mime, p;
    if (id === 'PIC') {
      const fmt = ascii(data, 1, 3).toLowerCase();
      mime = fmt === 'png' ? 'image/png' : 'image/jpeg';
      p = 4;
    } else {
      const mEnd = findTerm(data, 1, 0);
      mime = ascii(data, 1, mEnd - 1).toLowerCase() || 'image/jpeg';
      if (!mime.includes('/')) mime = 'image/' + (mime === 'png' ? 'png' : 'jpeg');
      p = mEnd + 1;
    }
    const picType = data[p];
    p += 1;
    const dEnd = findTerm(data, p, enc);
    p = dEnd + ((enc === 1 || enc === 2) ? 2 : 1);
    const img = data.slice(p);
    if (img.length > 100 && (picType === 3 || picType === 0 || !info.picture)) {
      info.picture = { mime: sniffImage(img) || mime, data: img };
    }
  }
}

async function readId3v1(file, info) {
  if (file.size < 128) return false;
  const b = await readBytes(file, file.size - 128, 128);
  if (ascii(b, 0, 3) !== 'TAG') return false;
  const s = (o, l) => clean(latin1.decode(b.subarray(o, o + l)));
  info.title = info.title || s(3, 30);
  info.artist = info.artist || s(33, 30);
  info.album = info.album || s(63, 30);
  info.year = info.year || s(93, 4);
  if (b[125] === 0 && b[126]) info.track = info.track || String(b[126]);
  if (!info.genre && GENRES[b[127]]) info.genre = GENRES[b[127]];
  info.tagged = true;
  return true;
}

/* ---------------- MP4 / M4A ---------------- */
const MP4_KEYS = {
  '©nam': 'title', '©ART': 'artist', '©alb': 'album', 'aART': 'albumArtist',
  '©gen': 'genre', '©day': 'year', '©wrt': 'composer'
};

async function readMp4(file, info) {
  const first = await readBytes(file, 0, 12);
  if (ascii(first, 4, 4) !== 'ftyp') return false;
  // Walk top-level atoms to find moov (it can be at the start or end of the file).
  let pos = 0;
  let moov = null;
  let guard = 0;
  while (pos + 8 <= file.size && guard++ < 1000) {
    const h = await readBytes(file, pos, 16);
    let size = u32(h, 0);
    const type = ascii(h, 4, 4);
    if (size === 1) size = u32(h, 8) * 4294967296 + u32(h, 12);
    else if (size === 0) size = file.size - pos;
    if (size < 8) break;
    if (type === 'moov') { moov = await readBytes(file, pos, Math.min(size, 64 * 1024 * 1024)); break; }
    pos += size;
  }
  if (!moov) return true;
  const findChild = (buf, start, end, name) => {
    let p = start;
    while (p + 8 <= end) {
      const sz = u32(buf, p);
      if (sz < 8) return null;
      if (ascii(buf, p + 4, 4) === name) return { start: p + 8, end: Math.min(end, p + sz) };
      p += sz;
    }
    return null;
  };
  // Duration from mvhd
  const mvhd = findChild(moov, 8, moov.length, 'mvhd');
  if (mvhd) {
    const v = moov[mvhd.start];
    const scale = v === 1 ? u32(moov, mvhd.start + 20) : u32(moov, mvhd.start + 12);
    const dur = v === 1 ? u32(moov, mvhd.start + 24) * 4294967296 + u32(moov, mvhd.start + 28) : u32(moov, mvhd.start + 16);
    if (scale) info.duration = dur / scale;
  }
  const udta = findChild(moov, 8, moov.length, 'udta');
  if (!udta) return true;
  const meta = findChild(moov, udta.start, udta.end, 'meta');
  if (!meta) return true;
  const ilst = findChild(moov, meta.start + 4, meta.end, 'ilst');
  if (!ilst) return true;
  let p = ilst.start;
  while (p + 8 <= ilst.end) {
    const sz = u32(moov, p);
    if (sz < 8) break;
    const name = latin1.decode(moov.subarray(p + 4, p + 8));
    const data = findChild(moov, p + 8, p + sz, 'data');
    if (data) {
      const type = u32(moov, data.start) & 0xffffff;
      const payload = moov.subarray(data.start + 8, data.end);
      if (MP4_KEYS[name]) {
        const v = clean(utf8.decode(payload));
        if (v && !info[MP4_KEYS[name]]) info[MP4_KEYS[name]] = v;
      } else if (name === 'trkn' && payload.length >= 4) {
        info.track = String((payload[2] << 8) + payload[3]);
      } else if (name === 'disk' && payload.length >= 4) {
        info.disc = String((payload[2] << 8) + payload[3]);
      } else if (name === 'gnre' && payload.length >= 2 && !info.genre) {
        info.genre = GENRES[((payload[0] << 8) + payload[1]) - 1] || '';
      } else if (name === 'cpil' && payload.length) {
        info.compilation = payload[0] ? '1' : '';
      } else if (name === 'covr' && !info.picture && payload.length > 100) {
        const mime = type === 14 ? 'image/png' : 'image/jpeg';
        info.picture = { mime: sniffImage(payload) || mime, data: payload.slice() };
      }
    }
    p += sz;
  }
  info.tagged = true;
  return true;
}

/* ---------------- FLAC ---------------- */
async function readFlac(file, info) {
  const sig = await readBytes(file, 0, 4);
  if (ascii(sig, 0, 4) !== 'fLaC') return false;
  let pos = 4;
  for (let i = 0; i < 64 && pos + 4 <= file.size; i++) {
    const h = await readBytes(file, pos, 4);
    const last = h[0] & 0x80;
    const type = h[0] & 0x7f;
    const len = u24(h, 1);
    pos += 4;
    if (type === 0) {
      const b = await readBytes(file, pos, 18);
      const rate = (b[10] << 12) | (b[11] << 4) | (b[12] >> 4);
      const total = (b[13] & 0x0f) * 4294967296 + u32(b, 14);
      if (rate) info.duration = total / rate;
    } else if (type === 4) {
      const b = await readBytes(file, pos, len);
      parseVorbisComments(b, info);
    } else if (type === 6 && !info.picture) {
      const b = await readBytes(file, pos, len);
      let p = 4;
      const mlen = u32(b, p); p += 4;
      const mime = ascii(b, p, mlen); p += mlen;
      const dlen = u32(b, p); p += 4 + dlen;
      p += 16;
      const ilen = u32(b, p); p += 4;
      info.picture = { mime: sniffImage(b.subarray(p, p + ilen)) || mime || 'image/jpeg', data: b.slice(p, p + ilen) };
    }
    pos += len;
    if (last) break;
  }
  info.tagged = true;
  return true;
}

function parseVorbisComments(b, info) {
  let p = 0;
  const vlen = u32le(b, p); p += 4 + vlen;
  const n = u32le(b, p); p += 4;
  const map = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist',
    GENRE: 'genre', TRACKNUMBER: 'track', DISCNUMBER: 'disc', DATE: 'year', YEAR: 'year', COMPILATION: 'compilation' };
  for (let i = 0; i < n && p + 4 <= b.length; i++) {
    const len = u32le(b, p); p += 4;
    const s = utf8.decode(b.subarray(p, p + len)); p += len;
    const eq = s.indexOf('=');
    if (eq < 0) continue;
    const k = map[s.slice(0, eq).toUpperCase()];
    if (k && !info[k]) info[k] = s.slice(eq + 1).trim();
  }
}

function sniffImage(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  return '';
}

function fromFilename(name) {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
  const out = {};
  const m = base.match(/^(?:(\d{1,3})[\s.\-]+)?(.+?)\s+-\s+(.+)$/);
  if (m) {
    if (m[1]) out.track = m[1];
    out.artist = m[2].trim();
    out.title = m[3].trim();
  } else {
    const t = base.match(/^(\d{1,3})[\s.\-]+(.+)$/);
    if (t) { out.track = t[1]; out.title = t[2].trim(); } else out.title = base;
  }
  return out;
}

/**
 * Reads tags from a File/Blob. Never throws; returns best-effort info.
 * @returns {Promise<{title,artist,album,albumArtist,genre,year,track,disc,duration?,picture?:{mime,data}}>}
 */
export async function readTags(file, name = file.name || '') {
  const info = {};
  try {
    const done = (await readId3v2(file, info)) || (await readMp4(file, info)) || (await readFlac(file, info));
    if (!done || !info.title) await readId3v1(file, info);
  } catch (err) {
    console.warn('Tag read failed for', name, err);
  }
  const guess = fromFilename(name);
  const genre = genreName(info.genre || '');
  return {
    title: info.title || guess.title || 'Untitled',
    artist: info.artist || guess.artist || info.albumArtist || 'Unknown Artist',
    album: info.album || 'Unknown Album',
    albumArtist: info.albumArtist || '',
    genre: genre || 'Unknown Genre',
    year: String(info.year || '').slice(0, 4),
    track: parseNum(info.track || guess.track),
    disc: parseNum(info.disc) || 1,
    compilation: info.compilation === '1',
    duration: info.duration || 0,
    picture: info.picture || null
  };
}

export const _test = { fromFilename, genreName, removeUnsync };
