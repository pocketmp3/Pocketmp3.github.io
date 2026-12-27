// PocketMP3 — main app: screens, menus and controls.
import * as lib from './library.js';
import * as player from './player.js';
import * as sound from './sound.js';
import { attachWheel, attachKeys } from './wheel.js';
import { searchPreviews, searchCatalog, appleEmbed } from './online.js';
import * as apple from './apple.js';
import * as skins from './skins.js';
import * as backup from './backup.js';
import { NoteCatch } from './game.js';
import { h, icon, hueOf, fmtTime } from './ui.js';

const $ = (id) => document.getElementById(id);
const device = $('device');
const viewsEl = $('views');
const titleEl = $('st-title');
const fileInput = $('file-input');

/* ---------------- Settings ---------------- */
const settings = Object.assign(
  { theme: 'grape', custom: { ...skins.DEFAULT_CUSTOM }, click: true, alarm: { on: false, h: 7, m: 0, sound: 'chime' } },
  readJson('pd.settings')
);
function readJson(k) { try { return JSON.parse(localStorage.getItem(k) || 'null') || {}; } catch { return {}; } }
function saveSettings() { try { localStorage.setItem('pd.settings', JSON.stringify(settings)); } catch { /* ignore */ } }

/* ---------------- Hold switch ---------------- */
let held = false;
function setHold(v) {
  held = v;
  device.classList.toggle('held', held);
  $('hold').setAttribute('aria-checked', String(held));
  updateStatus();
  toast(held ? 'Hold is on — controls locked' : 'Hold is off');
}
$('hold').addEventListener('click', () => setHold(!held));

/* ---------------- Toast ---------------- */
let toastTimer = 0;
function toast(msg, ms = 1600) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------------- Status bar ---------------- */
function updateStatus() {
  const left = $('st-left');
  left.replaceChildren(player.state.current ? icon(player.state.playing ? 'play' : 'pause') : '');
  const right = $('st-right');
  const d = new Date();
  right.replaceChildren(held ? icon('lock', 'lock') : '', h('span', { class: 'st-clock', text: d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '') }));
}
setInterval(updateStatus, 15000);

/* ---------------- Views & navigation ---------------- */
class View {
  constructor(title) {
    this.title = title;
    this.el = h('div', { class: 'view' });
  }
  mount() {}
  unmount() {}
  destroy() {}
  refresh() {}
  tick() {}
  center() {}
  centerLong() {}
  button() { return false; }
  onPlayer() {}
}

const stack = [];
const top = () => stack[stack.length - 1];

function setTitle(t) { titleEl.textContent = t; }

function push(view) {
  const prev = top();
  stack.push(view);
  viewsEl.append(view.el);
  if (prev) view.el.classList.add('enter-right');
  if (prev) prev.unmount();
  requestAnimationFrame(() => requestAnimationFrame(() => {
    view.el.classList.remove('enter-right');
    if (prev) prev.el.classList.add('leave-left');
  }));
  setTimeout(() => { if (prev && top() !== prev) { prev.el.hidden = true; prev.el.classList.remove('leave-left'); } }, 280);
  setTitle(view.title);
  view.mount();
  return view;
}

function pop() {
  if (stack.length <= 1) return false;
  const v = stack.pop();
  v.unmount();
  v.destroy();
  v.el.classList.add('leave-right');
  setTimeout(() => v.el.remove(), 280);
  const t = top();
  t.el.hidden = false;
  t.el.classList.add('leave-left');
  requestAnimationFrame(() => requestAnimationFrame(() => t.el.classList.remove('leave-left')));
  setTitle(t.title);
  t.refresh();
  t.mount();
  return true;
}

function popToRoot() { while (stack.length > 1) pop(); }

function replaceTop(view) {
  const v = stack.pop();
  v.unmount();
  v.destroy();
  v.el.remove();
  stack.push(view);
  viewsEl.append(view.el);
  setTitle(view.title);
  view.mount();
}

/* ---------------- Art helper ---------------- */
function artBox(artId, name, cls = '') {
  const box = h('div', { class: `art ${cls}`.trim() });
  const ph = () => {
    box.classList.add('ph');
    box.style.setProperty('--hue', hueOf(name || '?'));
    box.replaceChildren(icon('note'));
  };
  if (artId) {
    const url = lib.artUrlSync(artId);
    const set = (u) => {
      if (!u) return ph();
      box.classList.remove('ph');
      box.replaceChildren(h('img', { src: u, alt: '', draggable: 'false' }));
    };
    if (url) set(url); else { ph(); lib.artUrl(artId).then(set); }
  } else ph();
  return box;
}

function urlArt(url, name, cls = '') {
  const box = h('div', { class: `art ${cls}`.trim() });
  if (url) box.append(h('img', { src: url, alt: '', draggable: 'false', referrerpolicy: 'no-referrer' }));
  else { box.classList.add('ph'); box.style.setProperty('--hue', hueOf(name || '?')); box.append(icon('note')); }
  return box;
}

/** A cover made from up to 4 album covers (for playlists). */
function mosaic(artIds, name, cls = '') {
  if (artIds.length < 4) return artBox(artIds[0] || '', name, cls);
  const box = h('div', { class: `art mosaic ${cls}`.trim() });
  for (const id of artIds.slice(0, 4)) box.append(artBox(id, name, 'tile'));
  return box;
}

function totalTime(tracks) {
  const s = tracks.reduce((n, t) => n + (t.duration || 0), 0);
  const hrs = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return hrs ? `${hrs} hr ${m} min` : `${m} min`;
}

/* ---------------- List view ---------------- */
class ListView extends View {
  constructor(title, source, opts = {}) {
    super(title);
    this.source = source;
    this.opts = opts;
    this.sel = opts.sel || 0;
    this.list = h('ul', { class: 'list', role: 'listbox', 'aria-label': title });
    this.query = '';
    this.searchSel = false;
    if (opts.filter) this.buildSearch();
    if (opts.split) {
      this.side = h('div', { class: 'side' });
      this.el.classList.add('split');
      this.el.append(this.list, this.side);
    } else this.el.append(this.list);
    this.sbar = h('div', { class: 'sbar', 'aria-hidden': 'true' }, h('div', { class: 'sbar-thumb' }));
    this.el.append(this.sbar);
    this.list.addEventListener('scroll', () => this.updateScrollbar(), { passive: true });
    this.bindPointer();
    this.render();
  }

  /** Search box at the top of the list: touch it and the phone keyboard pops up; the list narrows as you type. */
  buildSearch() {
    this.input = h('input', {
      type: 'search', class: 'ls-input', placeholder: `Search ${this.title.replace(/^[\u201c"]|[\u201d"]$/g, '')}`,
      'aria-label': `Search in ${this.title}`, autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done'
    });
    this.clearBtn = h('button', { type: 'button', class: 'ls-clear', 'aria-label': 'Clear search', text: '\u00d7', hidden: true });
    this.searchBox = h('div', { class: 'lsearch', hidden: true }, h('span', { class: 'ls-icon', 'aria-hidden': 'true' }), this.input, this.clearBtn);
    this.input.addEventListener('input', () => { this.query = this.input.value; this.sel = 0; this.cur = null; this.render(); });
    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.input.blur();
        this.searchSel = false;
        const first = this.cur.findIndex((it) => !it.info);
        if (first >= 0) this.setSel(first);
        this.markSearch();
      }
    });
    this.input.addEventListener('focus', () => { this.searchSel = true; this.markSearch(); });
    this.clearBtn.addEventListener('click', () => { this.input.value = ''; this.query = ''; this.render(); this.input.focus(); });
    this.el.append(this.searchBox);
  }

  markSearch() {
    if (!this.searchBox) return;
    this.searchBox.classList.toggle('sel', this.searchSel);
    this.list.children[this.sel]?.classList.toggle('sel', !this.searchSel);
  }

  /** The slim position bar on the right side of the list. */
  updateScrollbar() {
    const { scrollHeight: sh, clientHeight: ch, scrollTop: st } = this.list;
    const show = sh > ch + 2;
    this.sbar.classList.toggle('on', show);
    if (!show) return;
    const thumb = this.sbar.firstChild;
    thumb.style.height = `${Math.max(12, (ch / sh) * 100)}%`;
    thumb.style.top = `${(st / sh) * 100}%`;
  }

  /** Long names on the highlighted row slide sideways so you can read them. */
  updateMarquee() {
    this.list.querySelectorAll('.row-label.marquee').forEach((el) => el.classList.remove('marquee'));
    const label = this.list.children[this.sel]?.querySelector('.row-label');
    if (!label || !label.isConnected) return;
    requestAnimationFrame(() => {
      const inner = label.firstChild;
      const extra = inner ? inner.scrollWidth - label.clientWidth : 0;
      if (extra > 4) {
        label.style.setProperty('--marq', `${-(extra + 10)}px`);
        label.style.setProperty('--marq-time', `${Math.max(4, extra / 22 + 3)}s`);
        label.classList.add('marquee');
      }
    });
  }

  items() { return typeof this.source === 'function' ? this.source() : this.source; }

  render() {
    const prevKey = this.cur?.[this.sel]?.key ?? this.cur?.[this.sel]?.label;
    let items = this.items();
    if (this.searchBox) {
      const many = items.filter((it) => !it.info).length >= 3;
      this.searchBox.hidden = !many && !this.query;
      if (this.query.trim()) {
        const words = this.query.trim().toLowerCase().split(/\s+/);
        items = items.filter((it) => !it.info && words.every((w) => `${it.label} ${it.sub || ''} ${it.find || ''}`.toLowerCase().includes(w)));
        if (!items.length) items = [info('No matches', 'Try fewer letters')];
      }
      this.clearBtn.hidden = !this.query;
    }
    this.cur = items;
    if (prevKey != null) {
      const i = items.findIndex((it) => (it.key ?? it.label) === prevKey);
      if (i >= 0) this.sel = i;
    }
    this.sel = Math.min(this.sel, items.length - 1);
    if (this.sel < 0 || items[this.sel]?.info) this.sel = items.findIndex((it) => !it.info);
    const rows = items.map((it, i) => {
      const li = h('li', {
        class: `row${it.info ? ' info' : ''}${it.section ? ' section' : ''}${it.art !== undefined ? ' with-art' : ''}${it.danger ? ' danger' : ''}${it.moving ? ' moving' : ''}`,
        role: 'option', 'aria-selected': String(i === this.sel), dataset: { i: String(i) }
      });
      if (it.art !== undefined) li.append(it.art);
      const text = h('span', { class: 'row-text' }, h('span', { class: 'row-label' }, h('span', { class: 'lbl', text: it.label })));
      if (it.sub) text.append(h('span', { class: 'row-sub', text: it.sub }));
      li.append(text);
      if (it.check) li.append(h('span', { class: 'row-check', text: '✓' }));
      if (it.detail != null) li.append(h('span', { class: 'row-detail', text: String(it.detail) }));
      if (it.arrow) li.append(h('span', { class: 'row-arrow', 'aria-hidden': 'true' }));
      if (i === this.sel && !this.searchSel) li.classList.add('sel');
      return li;
    });
    this.list.replaceChildren(...rows);
    this.ensureVisible();
    this.updateSide();
    this.updateMarquee();
    requestAnimationFrame(() => this.updateScrollbar());
  }

  refresh() { if (typeof this.source === 'function') this.render(); else this.updateSide(); }

  updateSide() {
    if (!this.side) return;
    const c = player.state.current;
    if (c) {
      this.side.replaceChildren(c.kind !== 'local' ? urlArt(c.artUrl, c.album) : artBox(c.artId, c.album), h('div', { class: 'side-cap', text: c.title }));
    } else {
      this.side.replaceChildren(h('div', { class: 'side-logo' }, h('span', { class: 'logo-ring' }), h('span', { text: 'PocketMP3' })));
    }
  }

  setSel(i, scroll = true) {
    if (this.searchSel) { this.searchSel = false; this.searchBox?.classList.remove('sel'); }
    const rows = this.list.children;
    rows[this.sel]?.classList.remove('sel');
    rows[this.sel]?.setAttribute('aria-selected', 'false');
    this.sel = i;
    rows[i]?.classList.add('sel');
    rows[i]?.setAttribute('aria-selected', 'true');
    if (scroll) this.ensureVisible();
    this.updateMarquee();
  }

  ensureVisible() {
    const row = this.list.children[this.sel];
    if (!row) return;
    const top0 = row.offsetTop;
    const bottom = top0 + row.offsetHeight;
    if (top0 < this.list.scrollTop) this.list.scrollTop = top0;
    else if (bottom > this.list.scrollTop + this.list.clientHeight) this.list.scrollTop = bottom - this.list.clientHeight;
  }

  tick(d) {
    const items = this.cur;
    const hasBox = this.searchBox && !this.searchBox.hidden;
    if (this.searchSel) {
      if (d < 0) return false;
      this.searchSel = false;
      const first = items.findIndex((it) => !it.info);
      if (first >= 0) this.setSel(first); else this.markSearch();
      this.markSearch();
      return true;
    }
    let i = this.sel;
    for (;;) {
      const n = i + d;
      if (n < 0 && hasBox) { this.searchSel = true; this.markSearch(); this.list.scrollTop = 0; return true; }
      if (n < 0 || n >= items.length) return false;
      i = n;
      if (!items[i].info) break;
    }
    this.setSel(i);
    if (this.opts.onMove) this.opts.onMove(items[i]);
    return true;
  }

  center() {
    if (this.searchSel && this.input) { this.input.focus(); return; }
    const it = this.cur[this.sel];
    if (it && !it.info && it.onSelect) it.onSelect(it, this);
  }
  centerLong() {
    const it = this.cur[this.sel];
    if (it && !it.info && it.onLong) it.onLong(it, this);
  }

  bindPointer() {
    let timer = 0;
    let start = null;
    let longFired = false;
    this.list.addEventListener('pointerdown', (e) => {
      const li = e.target.closest('li.row');
      if (!li || li.classList.contains('info')) return;
      start = { x: e.clientX, y: e.clientY, i: +li.dataset.i };
      longFired = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (held || !start) return;
        longFired = true;
        this.setSel(start.i, false);
        this.centerLong();
      }, 600);
    });
    const cancel = () => { clearTimeout(timer); start = null; };
    this.list.addEventListener('pointermove', (e) => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
    });
    this.list.addEventListener('pointerup', () => clearTimeout(timer));
    this.list.addEventListener('pointercancel', cancel);
    this.list.addEventListener('scroll', cancel, { passive: true });
    this.list.addEventListener('click', (e) => {
      if (longFired) { longFired = false; return; }
      const li = e.target.closest('li.row');
      if (!li || li.classList.contains('info')) return;
      if (held) { pokeLocked(); return; }
      sound.unlock();
      this.setSel(+li.dataset.i, false);
      this.center();
    });
    this.list.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  onPlayer(kind) { if (kind === 'track' && this.side) this.updateSide(); }
}

function info(label, sub) { return { label, sub, info: true }; }
function section(label) { return { label, info: true, section: true, key: `__sec_${label}` }; }

/* ---------------- Song lists ---------------- */
function songItems(tracks, { sub = 'artist', playlistId = null, numbered = false } = {}) {
  const ids = tracks.map((t) => t.id);
  const items = [];
  if (tracks.length > 1) {
    items.push({ key: '__shuffle', label: 'Shuffle', detail: '⤨', onSelect: () => { player.playList(ids, null, { shuffle: 'songs' }); push(new NowPlayingView()); } });
  }
  tracks.forEach((t, i) => {
    items.push({
      key: `${t.id}:${i}`,
      label: numbered && t.track ? `${t.track}. ${t.title}` : t.title,
      sub: sub === 'artist' ? t.artist : sub === 'artist-album' ? `${t.artist} — ${t.album}` : (sub === 'none' ? '' : sub),
      detail: t.duration ? fmtTime(t.duration) : '',
      onSelect: () => { player.playList(ids, i); push(new NowPlayingView()); },
      onLong: () => push(songOptions(t, { playlistId, index: i }))
    });
  });
  return items;
}

function emptyLibraryItems() {
  return [
    info('No songs yet', 'Add music from your phone or computer'),
    { label: 'Add Music…', arrow: true, onSelect: () => openFilePicker() }
  ];
}

function songsView(title, getTracks, opts = {}) {
  return new ListView(title, () => {
    const tracks = getTracks();
    if (!lib.count()) return emptyLibraryItems();
    if (!tracks.length) return [info(opts.empty || 'Nothing here yet')];
    return songItems(tracks, opts);
  }, { filter: true });
}

function songOptions(t, { playlistId, index } = {}) {
  const items = [
    { label: 'Play Next', onSelect: () => { player.playNext([t.id]); toast('Plays next'); pop(); } },
    { label: 'Add to Quick Mix', onSelect: async () => { await lib.addToPlaylist(lib.QUICK_MIX, [t.id]); toast('Added to Quick Mix'); pop(); } },
    { label: 'Add to Playlist…', arrow: true, onSelect: () => push(choosePlaylist([t.id])) }
  ];
  if (playlistId) {
    items.push({ label: playlistId === lib.QUICK_MIX ? 'Remove from Quick Mix' : 'Remove from Playlist', onSelect: async () => { await lib.removeFromPlaylist(playlistId, index); toast('Removed'); pop(); } });
  }
  items.push(
    { label: `Go to Album`, sub: t.album, arrow: true, onSelect: () => push(albumView(lib.albumKey(t))) },
    { label: `Go to Artist`, sub: t.artist, arrow: true, onSelect: () => push(artistView(t.artist)) },
    { label: 'Song Info', arrow: true, onSelect: () => push(songInfoView(t)) },
    { label: 'Remove from Library…', danger: true, arrow: true, onSelect: () => push(confirmView(`Remove “${t.title}” from this device?`, 'Remove', async () => { await lib.removeTrack(t.id); player.pruneMissing(); toast('Song removed'); pop(); pop(); })) }
  );
  return new ListView('Options', items);
}

function songInfoView(t) {
  const rows = [
    ['Title', t.title], ['Artist', t.artist], ['Album', t.album], ['Genre', t.genre], ['Year', t.year || '—'],
    ['Track', t.track || '—'], ['Length', fmtTime(t.duration)], ['Plays', t.plays || 0], ['File', t.fileName],
    ['Size', `${(t.size / 1048576).toFixed(1)} MB`]
  ];
  return new ListView('Song Info', rows.map(([k, v]) => ({ label: k, detail: v, info: false, key: k })));
}

function choosePlaylist(ids, back = 2) {
  const done = (msg) => { toast(msg); for (let i = 0; i < back; i++) pop(); };
  const what = ids.length === 1 ? '' : ` (${ids.length} songs)`;
  return new ListView(`Add to\u2026${what}`, () => [
    { label: 'New Playlist\u2026', arrow: true, onSelect: () => ask({ title: 'New Playlist', label: 'Playlist name', placeholder: 'My Mix', ok: 'Create' }, async (name) => { await lib.createPlaylist(name, ids); done('Playlist created'); }) },
    { label: 'Quick Mix', onSelect: async () => { await lib.addToPlaylist(lib.QUICK_MIX, ids); done('Added to Quick Mix'); } },
    ...lib.playlists().map((p) => ({ key: p.id, label: p.name, detail: p.trackIds.length, art: mosaic(lib.playlistArt(p.id), p.name, 'thumb'), onSelect: async () => { await lib.addToPlaylist(p.id, ids); done(`Added to ${p.name}`); } }))
  ], { filter: true });
}

function confirmView(question, yes, onYes) {
  return new ListView('Are you sure?', [
    info(question),
    { label: 'Cancel', onSelect: () => pop() },
    { label: yes, danger: true, onSelect: onYes }
  ], { sel: 1 });
}

/* ---------------- On-screen search keyboard ---------------- */
const KB_LAYOUTS = {
  abc: [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', { k: 'del', label: '⌫' }],
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '\'', '&', '-'],
    [{ k: 'mode', label: '123', w: 2 }, { k: ' ', label: 'Space', w: 5 }, { k: 'go', label: 'Search', w: 3 }]
  ],
  num: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['.', ',', '?', '!', '(', ')', '/', ':', '#', { k: 'del', label: '⌫' }],
    ['@', '+', '=', '$', '%', '*', '"', '_', '~', ';'],
    [{ k: 'mode', label: 'ABC', w: 2 }, { k: ' ', label: 'Space', w: 5 }, { k: 'go', label: 'Search', w: 3 }]
  ]
};

/**
 * A retro keyboard on the PocketMP3 screen. Spin the ring to move between keys, press the
 * middle button to type, or tap keys. The ⌨ button opens the phone's own keyboard instead.
 * opts.live(q) -> short text shown under the field while typing (optional)
 * opts.onSubmit(q) -> run the search (usually pushes a results screen)
 */
class SearchView extends View {
  constructor(title, opts) {
    super(title);
    this.opts = opts;
    this.q = '';
    this.mode = 'abc';
    this.idx = 0;
    this.el.classList.add('sv');
    this.text = h('span', { class: 'sv-text' });
    this.caret = h('span', { class: 'sv-caret', 'aria-hidden': 'true' });
    const phoneKb = h('button', { type: 'button', class: 'sv-phone', 'aria-label': 'Use phone keyboard', text: '⌨' });
    phoneKb.addEventListener('click', () => {
      if (held) return pokeLocked();
      ask({ title: opts.phoneTitle || title, label: opts.label || 'Search', placeholder: opts.placeholder || 'Type to search', value: this.q, ok: 'Search', type: 'search' }, (v) => { this.q = v; this.renderField(); this.submit(); });
    });
    this.field = h('div', { class: 'sv-field', role: 'textbox', 'aria-label': 'Search text' }, this.text, this.caret, phoneKb);
    this.status = h('div', { class: 'sv-status' });
    this.kb = h('div', { class: 'sv-kb', role: 'group', 'aria-label': 'Keyboard' });
    this.kb.addEventListener('click', (e) => {
      const key = e.target.closest('.key');
      if (!key) return;
      if (held) return pokeLocked();
      sound.unlock();
      this.idx = +key.dataset.i;
      this.press();
    });
    this.el.append(this.field, this.status, this.kb);
    this.onKey = (e) => this.physicalKey(e);
    this.renderKeys();
    this.renderField();
  }

  keys() { return KB_LAYOUTS[this.mode].flat().map((k) => (typeof k === 'string' ? { k, label: k } : k)); }

  renderKeys() {
    const keys = this.keys();
    this.idx = Math.min(this.idx, keys.length - 1);
    this.kb.replaceChildren(...keys.map((k, i) => {
      const b = h('button', { type: 'button', class: `key${k.k.length > 1 || k.k === ' ' ? ' wide' : ''}${k.k === 'go' ? ' go' : ''}${i === this.idx ? ' sel' : ''}`, dataset: { i: String(i) }, 'aria-label': k.k === 'del' ? 'Delete' : k.label, text: k.label, tabindex: '-1' });
      if (k.w) b.style.gridColumn = `span ${k.w}`;
      return b;
    }));
  }

  renderField() {
    this.text.textContent = this.q;
    this.field.classList.toggle('empty', !this.q);
    this.text.dataset.placeholder = this.opts.placeholder || 'Type to search';
    const live = this.q.trim() && this.opts.live ? this.opts.live(this.q) : '';
    this.status.textContent = live || (this.q ? 'Press Search when ready' : 'Spin to pick a letter · press center to type');
  }

  setIdx(i) {
    const n = this.kb.children.length;
    this.kb.children[this.idx]?.classList.remove('sel');
    this.idx = ((i % n) + n) % n;
    this.kb.children[this.idx]?.classList.add('sel');
  }

  type(ch) {
    if (this.q.length >= 60) return;
    this.q += ch;
    this.renderField();
  }

  press() {
    const k = this.keys()[this.idx];
    if (!k) return;
    if (k.k === 'del') { this.q = this.q.slice(0, -1); this.renderField(); }
    else if (k.k === 'mode') { this.mode = this.mode === 'abc' ? 'num' : 'abc'; this.renderKeys(); }
    else if (k.k === 'go') this.submit();
    else this.type(this.q ? k.k.toLowerCase() : k.k);
  }

  submit() {
    const q = this.q.trim();
    if (!q) { toast('Type something to search'); return; }
    this.opts.onSubmit(q);
  }

  tick(d) { this.setIdx(this.idx + d); return true; }
  center() { this.press(); }
  centerLong() { this.q = ''; this.renderField(); toast('Cleared'); }
  button(z) {
    // The ring's sides jump a whole row on the keyboard.
    if (z === 'next' || z === 'prev') { this.setIdx(this.idx + (z === 'next' ? 10 : -10)); return true; }
    return false;
  }

  /** Typing on a computer keyboard goes straight into the search. */
  physicalKey(e) {
    if (top() !== this || !$('sheet').hidden || held || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Backspace') { this.q = this.q.slice(0, -1); this.renderField(); }
    else if (e.key === 'Enter') this.submit();
    else if (e.key.length === 1 && e.key !== ' ' ? true : e.key === ' ' && this.q) this.type(e.key);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  mount() { window.addEventListener('keydown', this.onKey, true); }
  unmount() { window.removeEventListener('keydown', this.onKey, true); }
}

function searchScreen(title, opts) { push(new SearchView(title, opts)); }

/* ---------------- Music menus ---------------- */
function albumView(key) {
  const a = lib.album(key);
  const title = a ? a.name : 'Album';
  return new ListView(title, () => {
    const al = lib.album(key);
    if (!al) return [info('This album is gone')];
    const header = { label: al.name, sub: `${al.artist}${al.year ? ' · ' + al.year : ''}`, art: artBox(al.artId, al.name), info: true, key: '__head' };
    return [header, ...songItems(al.tracks, { sub: 'none', numbered: true }),
      { key: '__addalbum', label: 'Add Album to Playlist\u2026', arrow: true, onSelect: () => push(choosePlaylist(al.tracks.map((t) => t.id), 1)) }];
  }, { filter: true });
}

function albumsList(getAlbums, title = 'Albums') {
  return new ListView(title, () => {
    if (!lib.count()) return emptyLibraryItems();
    const albums = getAlbums();
    return albums.map((a) => ({ key: a.key, label: a.name, sub: a.artist, art: artBox(a.artId, a.name, 'thumb'), arrow: true, onSelect: () => push(albumView(a.key)), onLong: () => push(choosePlaylist(a.tracks.map((t) => t.id), 1)) }));
  }, { filter: true });
}

function artistView(name) {
  return new ListView(name, () => {
    const albums = lib.artistAlbums(name);
    if (!albums.length) return [info('No songs by this artist')];
    return [
      { key: '__all', label: 'All Songs', detail: lib.artistTracks(name).length, arrow: true, onSelect: () => push(songsView(name, () => lib.artistTracks(name), { sub: 'none' })) },
      ...albums.map((a) => ({ key: a.key, label: a.name, sub: a.year || '', art: artBox(a.artId, a.name, 'thumb'), arrow: true, onSelect: () => push(albumView(a.key)), onLong: () => push(choosePlaylist(a.tracks.map((t) => t.id), 1)) })),
      { key: '__addall', label: 'Add Artist to Playlist\u2026', arrow: true, onSelect: () => push(choosePlaylist(lib.artistTracks(name).map((t) => t.id), 1)) }
    ];
  }, { filter: true });
}

/** Tap songs to check them into (or out of) a playlist. */
function songPicker(id) {
  return new ListView('Add Songs', () => {
    const pl = lib.playlist(id);
    if (!pl) return [info('Playlist deleted')];
    if (!lib.count()) return emptyLibraryItems();
    const inList = new Set(pl.trackIds);
    return [
      { key: '__done', label: `Done \u2014 ${pl.trackIds.length} song${pl.trackIds.length === 1 ? '' : 's'}`, arrow: true, onSelect: () => pop() },
      ...lib.allTracks().map((t) => ({
        key: t.id, label: t.title, sub: t.artist, check: inList.has(t.id),
        onSelect: async () => {
          if (inList.has(t.id)) await lib.removeFromPlaylist(id, pl.trackIds.indexOf(t.id));
          else await lib.addToPlaylist(id, [t.id]);
        }
      }))
    ];
  }, { sel: 1, filter: true });
}

/** Rearrange a playlist with the ring: press to pick up, spin to move, press to drop. */
class ReorderView extends ListView {
  constructor(id) {
    const st = { holding: null }; // which song is picked up (index), or null
    super('Rearrange', () => {
      const tracks = lib.playlistTracks(id);
      return [
        info(st.holding == null ? 'Press center to pick up a song' : 'Spin to move \u00b7 press center to drop', st.holding == null ? 'or tap a song, then tap where it goes' : ''),
        ...tracks.map((t, i) => ({ key: `${t.id}:${i}`, label: t.title, sub: t.artist, moving: st.holding === i, detail: st.holding === i ? '\u2195' : '' }))
      ];
    }, { sel: 1 });
    this.pid = id;
    this.st = st;
  }
  async move(to) {
    const n = lib.playlistTracks(this.pid).length;
    to = Math.max(0, Math.min(n - 1, to));
    const from = this.st.holding;
    if (to === from) return false;
    this.st.holding = to;
    this.sel = to + 1;
    this.cur = null; // keep the selection on the moved song, not its old spot
    await lib.moveInPlaylist(this.pid, from, to);
    this.render();
    return true;
  }
  tick(d) {
    if (this.st.holding == null) return super.tick(d);
    this.move(this.st.holding + d);
    return true;
  }
  center() {
    const idx = this.sel - 1;
    if (idx < 0) return;
    if (this.st.holding == null) { this.st.holding = idx; this.cur = null; this.render(); return; }
    const finish = () => { this.st.holding = null; this.cur = null; this.render(); };
    if (idx !== this.st.holding) this.move(idx).then(finish); else finish();
  }
  button(z) {
    if (z === 'menu' && this.st.holding != null) { this.st.holding = null; this.cur = null; this.render(); return true; }
    return false;
  }
}

function playlistView(id) {
  const p = lib.playlist(id);
  return new ListView(p ? p.name : 'Playlist', () => {
    const pl = lib.playlist(id);
    if (!pl) return [info('Playlist deleted')];
    const tracks = lib.playlistTracks(id);
    const items = [];
    if (tracks.length) items.push({ key: '__head', label: `${tracks.length} song${tracks.length === 1 ? '' : 's'}`, sub: totalTime(tracks), art: mosaic(lib.playlistArt(id), pl.name), info: true });
    items.push({ key: '__add', label: 'Add Songs\u2026', sub: 'Tap songs to check them on or off', arrow: true, onSelect: () => push(songPicker(id)) });
    if (tracks.length > 1) items.push({ key: '__order', label: 'Rearrange Songs\u2026', sub: 'Move songs up or down with the ring', arrow: true, onSelect: () => push(new ReorderView(id)) });
    if (tracks.length) items.push(...songItems(tracks, { playlistId: id }));
    else items.push(info(id === lib.QUICK_MIX ? 'Quick Mix is empty' : 'No songs yet', 'Choose Add Songs to fill it'));
    if (tracks.length) {
      if (id === lib.QUICK_MIX) {
        items.push({ key: '__save', label: 'Save as Playlist…', arrow: true, onSelect: () => ask({ title: 'Save Quick Mix', label: 'Playlist name', placeholder: 'My Mix', ok: 'Save' }, async (name) => { await lib.createPlaylist(name, pl.trackIds); await lib.clearPlaylist(lib.QUICK_MIX); toast('Saved'); }) });
        items.push({ key: '__clear', label: 'Clear Quick Mix…', danger: true, arrow: true, onSelect: () => push(confirmView('Empty the Quick Mix?', 'Clear', async () => { await lib.clearPlaylist(lib.QUICK_MIX); pop(); })) });
      }
    }
    if (id !== lib.QUICK_MIX) {
      items.push({ key: '__rename', label: 'Rename…', arrow: true, onSelect: () => ask({ title: 'Rename Playlist', label: 'Name', value: pl.name, ok: 'Save' }, async (name) => { pl.name = name.trim() || pl.name; await lib.addToPlaylist(id, []); top().title = pl.name; setTitle(pl.name); }) });
      items.push({ key: '__del', label: 'Delete Playlist…', danger: true, arrow: true, onSelect: () => push(confirmView(`Delete “${pl.name}”? Songs stay in your library.`, 'Delete', async () => { await lib.deletePlaylist(id); pop(); pop(); })) });
    }
    return items;
  }, { filter: true });
}

function newPlaylistFlow() {
  ask({ title: 'New Playlist', label: 'Playlist name', placeholder: 'Road Trip', ok: 'Create' }, async (name) => {
    const p = await lib.createPlaylist(name);
    push(playlistView(p.id));
    push(songPicker(p.id));
    toast('Tap songs to add them');
  });
}

function playlistsView() {
  return new ListView('Playlists', () => [
    { key: '__new', label: 'New Playlist\u2026', arrow: true, onSelect: newPlaylistFlow },
    { key: lib.QUICK_MIX, label: 'Quick Mix', detail: lib.playlist(lib.QUICK_MIX)?.trackIds.length || '', art: mosaic(lib.playlistArt(lib.QUICK_MIX), 'Quick Mix', 'thumb'), arrow: true, onSelect: () => push(playlistView(lib.QUICK_MIX)) },
    { key: '__recent', label: 'Recently Added', arrow: true, onSelect: () => push(songsView('Recently Added', () => lib.recentlyAdded(), { empty: 'No songs yet' })) },
    { key: '__most', label: 'Most Played', arrow: true, onSelect: () => push(songsView('Most Played', () => lib.mostPlayed(), { empty: 'Play some songs first' })) },
    ...lib.playlists().map((p) => ({ key: p.id, label: p.name, sub: `${p.trackIds.length} song${p.trackIds.length === 1 ? '' : 's'}`, art: mosaic(lib.playlistArt(p.id), p.name, 'thumb'), arrow: true, onSelect: () => push(playlistView(p.id)) })),
  ], { filter: true });
}

function musicView() {
  return new ListView('Music', () => [
    { label: 'Quick Mix', arrow: true, onSelect: () => push(playlistView(lib.QUICK_MIX)) },
    { label: 'Playlists', arrow: true, onSelect: () => push(playlistsView()) },
    { label: 'Artists', arrow: true, onSelect: () => push(new ListView('Artists', () => (lib.count() ? lib.artists().map((a) => ({ key: a.name, label: a.name, detail: a.count, arrow: true, onSelect: () => push(artistView(a.name)) })) : emptyLibraryItems()), { filter: true })) },
    { label: 'Albums', arrow: true, onSelect: () => push(albumsList(() => lib.albums())) },
    { label: 'Songs', arrow: true, onSelect: () => push(songsView('Songs', () => lib.allTracks())) },
    { label: 'Genres', arrow: true, onSelect: () => push(new ListView('Genres', () => (lib.count() ? lib.genres().map((g) => ({ key: g.name, label: g.name, detail: g.count, arrow: true, onSelect: () => push(songsView(g.name, () => lib.genreTracks(g.name))) })) : emptyLibraryItems()), { filter: true })) },
    { label: 'Album Shelf', arrow: true, onSelect: () => push(new ShelfView()) },
    { label: 'Search\u2026', arrow: true, onSelect: () => searchScreen('Search Music', {
      placeholder: 'Song, artist or album',
      live: (q) => { const n = lib.search(q).length; return `${n} match${n === 1 ? '' : 'es'}`; },
      onSubmit: (q) => push(songsView(`\u201c${q}\u201d`, () => lib.search(q), { sub: 'artist-album', empty: 'No matches' }))
    }) }
  ]);
}

/* ---------------- Now Playing ---------------- */
class NowPlayingView extends View {
  constructor() {
    super('Now Playing');
    this.el.classList.add('np');
    this.count = h('div', { class: 'np-count' });
    this.artWrap = h('div', { class: 'np-art' });
    this.tTitle = h('div', { class: 'np-title' });
    this.tArtist = h('div', { class: 'np-artist' });
    this.tAlbum = h('div', { class: 'np-album' });
    this.badges = h('div', { class: 'np-badges' });
    this.fill = h('div', { class: 'bar-fill' });
    this.knob = h('div', { class: 'bar-knob' });
    this.bar = h('div', { class: 'bar' }, this.fill, this.knob);
    this.el1 = h('span', { class: 'np-t' });
    this.el2 = h('span', { class: 'np-t' });
    this.mode = 'normal'; // normal | scrub | volume
    this.volFill = h('div', { class: 'bar-fill' });
    this.volRow = h('div', { class: 'np-vol', hidden: true }, icon('speaker'), h('div', { class: 'bar' }, this.volFill), icon('speakerLoud'));
    this.timeRow = h('div', { class: 'np-time' }, this.el1, this.bar, this.el2);
    this.empty = h('div', { class: 'np-empty', hidden: true }, icon('note'), h('p', { text: 'Nothing playing' }), h('p', { class: 'hint', text: 'Pick a song from Music' }));
    this.main = h('div', { class: 'np-main' }, this.artWrap, h('div', { class: 'np-info' }, this.tTitle, this.tArtist, this.tAlbum, this.badges));
    this.el.append(this.count, this.main, this.timeRow, this.volRow, this.empty);
    this.scrubT = null;      // where the scrubber is pointing (seconds) while scrubbing
    this.lastSeekAt = 0;
    this.clickAcc = 0;
    this.bindBar();
    this.renderTrack();
  }

  /** Drag along the progress bar with a finger. */
  bindBar() {
    let dragging = false;
    const at = (e) => {
      const r = this.bar.getBoundingClientRect();
      const { d } = player.time();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d;
    };
    this.bar.addEventListener('pointerdown', (e) => {
      if (held) return pokeLocked();
      if (!player.time().d) return;
      dragging = true;
      this.bar.setPointerCapture(e.pointerId);
      this.setMode('scrub');
      this.scrubTo(at(e));
    });
    this.bar.addEventListener('pointermove', (e) => { if (dragging) { this.setMode('scrub'); this.scrubTo(at(e)); } });
    const end = () => { if (!dragging) return; dragging = false; this.commitSeek(); };
    this.bar.addEventListener('pointerup', end);
    this.bar.addEventListener('pointercancel', end);
  }

  /**
   * On phones/tablets the ring always scrubs (volume is on the phone's side buttons).
   * On computers it changes volume until you press center to switch to scrubbing.
   */
  static get ringScrubs() {
    return !player.volumeSupported || /iP(hone|ad|od)|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || window.matchMedia?.('(pointer: coarse)').matches;
  }

  get wantsAngle() {
    return !!player.state.current && player.time().d > 0 && (this.mode === 'scrub' || (NowPlayingView.ringScrubs && this.mode !== 'volume'));
  }

  /** Moves the scrubber; the song itself jumps there a moment later (smooth, not jerky). */
  scrubTo(sec) {
    const { d } = player.time();
    if (!d) return;
    this.scrubT = Math.max(0, Math.min(d - 0.5, sec));
    this.renderTime();
    clearTimeout(this.seekTimer);
    if (performance.now() - this.lastSeekAt > 350) this.commitSeek(false);
    else this.seekTimer = setTimeout(() => this.commitSeek(false), 120);
  }

  commitSeek(done = true) {
    clearTimeout(this.seekTimer);
    if (this.scrubT == null) return;
    this.lastSeekAt = performance.now();
    player.seek(this.scrubT);
    if (done) {
      const target = this.scrubT;
      // Keep showing the target until the player catches up, so the bar doesn't jump back.
      clearTimeout(this.releaseTimer);
      this.releaseTimer = setTimeout(() => { if (this.scrubT === target) { this.scrubT = null; this.renderTime(); } }, 700);
    }
  }

  /** Finger moved around the ring by d degrees. Two full turns = the whole song; fast spins go further. */
  angle(d) {
    const { t, d: dur } = player.time();
    if (!dur) return;
    if (this.mode !== 'scrub') this.setMode('scrub');
    else this.setMode('scrub'); // restart the "back to normal" timer
    const now = performance.now();
    const dt = Math.max(8, now - (this.lastAngleAt || 0));
    this.lastAngleAt = now;
    const speed = Math.abs(d) / dt; // degrees per millisecond
    const boost = Math.max(1, Math.min(4, 1 + (speed - 0.25) * 2.5));
    const perDeg = Math.max(dur / 720, 0.04);
    this.scrubTo((this.scrubT ?? t) + d * perDeg * boost);
    this.clickAcc += Math.abs(d);
    if (this.clickAcc >= 18) { this.clickAcc = 0; clickSound(); }
  }

  dragEnd() { if (this.mode === 'scrub') this.commitSeek(); }

  renderTrack() {
    const c = player.state.current;
    const has = !!c;
    this.main.hidden = !has;
    this.timeRow.hidden = !has;
    this.count.hidden = !has;
    this.empty.hidden = has;
    if (!c) return;
    const n = player.state.order.length;
    this.count.textContent = `${player.state.pos + 1} of ${n}`;
    this.tTitle.textContent = c.title;
    this.tArtist.textContent = c.artist;
    this.tAlbum.textContent = c.kind === 'preview' ? `${c.album} · 30-sec preview` : c.album;
    this.artWrap.replaceChildren(c.kind !== 'local' ? urlArt(c.artUrl, c.album) : artBox(c.artId, c.album));
    this.renderBadges();
    this.renderTime();
  }

  renderBadges() {
    const s = player.state;
    const b = [];
    if (s.shuffle !== 'off') b.push(h('span', { class: 'badge', title: 'Shuffle' }, icon('shuffle'), s.shuffle === 'albums' ? 'Albums' : ''));
    if (s.repeat !== 'off') b.push(h('span', { class: 'badge', title: 'Repeat' }, icon('repeat'), s.repeat === 'one' ? '1' : ''));
    this.badges.replaceChildren(...b);
  }

  renderTime() {
    const { t: now, d } = player.time();
    const t = this.scrubT ?? now;
    const pct = d ? Math.min(100, (t / d) * 100) : 0;
    this.fill.style.width = `${pct}%`;
    this.knob.style.left = `${pct}%`;
    this.el1.textContent = fmtTime(t);
    this.el2.textContent = d ? `-${fmtTime(d - t)}` : '--:--';
  }

  setMode(m) {
    this.mode = m;
    this.el.classList.toggle('scrubbing', m === 'scrub');
    this.volRow.hidden = m !== 'volume';
    this.timeRow.hidden = !player.state.current || m === 'volume';
    clearTimeout(this.modeTimer);
    if (m !== 'scrub' && this.scrubT != null) this.commitSeek();
    if (m !== 'normal') this.modeTimer = setTimeout(() => this.setMode('normal'), 2500);
    if (m === 'volume') this.volFill.style.width = `${Math.round(player.el.volume * 100)}%`;
  }

  tick(d) {
    if (!player.state.current) return false;
    if (this.mode === 'scrub' || (NowPlayingView.ringScrubs && this.mode !== 'volume')) {
      this.setMode('scrub');
      const { t, d: dur } = player.time();
      this.scrubTo((this.scrubT ?? t) + d * Math.max(2, dur / 50));
      return true;
    }
    player.setVolume(player.el.volume + d * 0.05);
    this.setMode('volume');
    return true;
  }

  center() {
    if (!player.state.current) return;
    this.setMode(this.mode === 'scrub' ? 'normal' : 'scrub');
    if (this.mode === 'scrub') toast('Spin to move through the song', 1200);
  }

  centerLong() {
    const c = player.state.current;
    if (c?.kind === 'local') { const t = lib.track(c.id); if (t) push(songOptions(t)); }
    else if (c?.kind === 'preview') push(previewOptions(c));
  }

  mount() {
    this.renderTrack();
    if (NowPlayingView.ringScrubs && !NowPlayingView.hinted) {
      NowPlayingView.hinted = true;
      setTimeout(() => toast('Spin the ring to move through the song \u00b7 volume: side buttons', 2600), 400);
    }
  }
  unmount() { clearTimeout(this.modeTimer); this.setMode('normal'); }

  onPlayer(kind) {
    if (kind === 'time') this.renderTime();
    else if (kind === 'mode') this.renderBadges();
    else if (kind === 'track' || kind === 'queue') this.renderTrack();
  }
}

/* ---------------- Album Shelf (3D cover browser) ---------------- */
class ShelfView extends View {
  constructor() {
    super('Album Shelf');
    this.el.classList.add('shelf');
    this.stage = h('div', { class: 'shelf-stage' });
    this.cap1 = h('div', { class: 'shelf-title' });
    this.cap2 = h('div', { class: 'shelf-artist' });
    this.el.append(this.stage, h('div', { class: 'shelf-cap' }, this.cap1, this.cap2));
    this.index = 0;
    this.covers = new Map();
    this.load();
    let sx = null;
    this.stage.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    this.stage.addEventListener('pointerup', (e) => {
      if (sx == null || held) return;
      const dx = e.clientX - sx;
      sx = null;
      if (Math.abs(dx) > 24) this.tick(dx < 0 ? 1 : -1, true);
      else {
        const cov = e.target.closest('.cover');
        if (!cov) return;
        const i = +cov.dataset.i;
        if (i === this.index) this.center(); else { this.index = i; this.layout(); }
      }
    });
  }
  load() {
    this.albums = lib.albums();
    this.index = Math.min(this.index, Math.max(0, this.albums.length - 1));
    this.stage.replaceChildren();
    this.covers.clear();
    this.layout();
  }
  refresh() { this.load(); }
  layout() {
    const a = this.albums;
    if (!a.length) {
      this.cap1.textContent = 'No albums yet';
      this.cap2.textContent = 'Add music to fill your shelf';
      return;
    }
    const lo = Math.max(0, this.index - 5);
    const hi = Math.min(a.length - 1, this.index + 5);
    for (const [i, el] of this.covers) if (i < lo || i > hi) { el.remove(); this.covers.delete(i); }
    for (let i = lo; i <= hi; i++) {
      let el = this.covers.get(i);
      if (!el) {
        el = artBox(a[i].artId, a[i].name, 'cover');
        el.dataset.i = String(i);
        this.covers.set(i, el);
        this.stage.append(el);
      }
      const k = i - this.index;
      const sgn = Math.sign(k);
      const x = k === 0 ? 0 : sgn * (38 + (Math.abs(k) - 1) * 13);
      el.style.transform = k === 0 ? 'translate(-50%, -50%) translateZ(40px)' : `translate(-50%, -50%) translateX(${x}cqw) rotateY(${-sgn * 62}deg) scale(0.82)`;
      el.style.zIndex = String(100 - Math.abs(k));
      el.classList.toggle('front', k === 0);
    }
    this.cap1.textContent = a[this.index].name;
    this.cap2.textContent = a[this.index].artist;
  }
  tick(d, fromSwipe) {
    const n = Math.max(0, Math.min(this.albums.length - 1, this.index + d));
    if (n === this.index) return false;
    this.index = n;
    this.layout();
    if (fromSwipe) clickSound();
    return true;
  }
  center() { const a = this.albums[this.index]; if (a) push(albumView(a.key)); }
}

/* ---------------- Apple Music ---------------- */
function previewOptions(p) {
  const items = [{ label: 'Play Preview', onSelect: () => { player.playList([p], 0); replaceTop(new NowPlayingView()); } }];
  if (p.link) items.push({ label: 'Open in Apple Music', arrow: true, onSelect: () => window.open(p.link, '_blank', 'noopener') });
  items.push(info(`${p.title} — ${p.artist}`, p.album));
  return new ListView('Preview', items);
}

function runPreviewSearch(q) {
  const view = new ListView(`“${q}”`, [info('Searching…')], { filter: true });
  push(view);
  searchPreviews(q).then((results) => {
    view.source = results.length ? results.map((p, i) => ({
      key: `${p.url}`, label: p.title, sub: p.artist, art: urlArt(p.art, p.album, 'thumb'),
      onSelect: () => { player.playList(results, i); push(new NowPlayingView()); },
      onLong: () => push(previewOptions(p))
    })) : [info('No previews found', 'Try another search')];
    view.render();
  }).catch((err) => {
    console.warn(err);
    view.source = [info('Couldn’t reach previews', `Details: ${err?.message || err}`)];
    view.render();
  });
}

function askPreviews() {
  searchScreen('Previews', { placeholder: 'Song or artist', onSubmit: (q) => runPreviewSearch(q) });
}

function appleSongItems(songs) {
  return songs.map((s, i) => ({
    key: `${s.id}:${i}`, label: s.title, sub: s.artist, detail: s.duration ? fmtTime(s.duration) : '',
    art: urlArt(s.art, s.album, 'thumb'),
    onSelect: () => { player.playList(songs, i); push(new NowPlayingView()); }
  }));
}

/** A list that fills itself from Apple Music once the data arrives. */
function asyncList(title, load, toItems) {
  const view = new ListView(title, [info('Loading…')], { filter: true });
  load().then((data) => {
    const items = toItems(data);
    view.source = items.length ? items : [info('Nothing here yet')];
    view.render();
  }).catch((err) => {
    console.warn(err);
    view.source = [info('Couldn’t load from Apple Music', navigator.onLine ? 'Please try again' : 'You’re offline')];
    view.render();
  });
  return view;
}

function collectionView(c) {
  return asyncList(c.name, () => apple.tracksOf(c), (songs) => (songs.length ? [
    ...(songs.length > 1 ? [{ key: '__shuffle', label: 'Shuffle', detail: '⤨', onSelect: () => { player.playList(songs, null, { shuffle: 'songs' }); push(new NowPlayingView()); } }] : []),
    ...appleSongItems(songs)
  ] : []));
}

function collectionItems(list) {
  return list.filter((c) => /albums|playlists/.test(c.type)).map((c) => ({
    key: c.id, label: c.name, sub: c.artist, art: urlArt(c.art, c.name, 'thumb'), arrow: true, onSelect: () => push(collectionView(c))
  }));
}

function appleSearch(q) {
  return asyncList(`“${q}”`, () => apple.search(q), (r) => [
    ...(r.songs.length ? [section('Songs')] : []), ...appleSongItems(r.songs),
    ...(r.albums.length ? [section('Albums')] : []), ...collectionItems(r.albums),
    ...(r.playlists.length ? [section('Playlists')] : []), ...collectionItems(r.playlists)
  ]);
}

async function appleSignIn() {
  try {
    const ok = await apple.signIn();
    if (ok) { try { localStorage.setItem('pd.apple', '1'); } catch { /* ignore */ } }
    toast(ok ? 'Signed in to Apple Music' : 'Sign-in cancelled');
  } catch (err) {
    console.warn(err);
    toast('Couldn’t sign in to Apple Music', 2400);
  }
}

/* ---------------- Apple Music: free embedded player ---------------- */
class EmbedView extends View {
  constructor(link) {
    super(link.name || 'Apple Music');
    this.link = link;
    this.el.classList.add('embed-view');
    this.frameWrap = h('div', { class: 'embed-wrap' });
    this.el.append(this.frameWrap);
  }
  mount() {
    if (this.frameWrap.firstChild) return;
    player.pause();
    // Apple's official embed code settings.
    this.frameWrap.append(h('iframe', {
      src: this.link.embed, title: 'Apple Music player', class: 'embed-frame',
      allow: 'autoplay *; encrypted-media *; fullscreen *; clipboard-write',
      sandbox: 'allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation',
      referrerpolicy: 'strict-origin-when-cross-origin'
    }));
    if (!EmbedView.hinted) {
      EmbedView.hinted = true;
      setTimeout(() => toast('Use the buttons on screen · MENU to go back', 2600), 500);
    }
  }
  button(zone) {
    if (zone === 'menu') return false;
    toast('Tap play on the screen for Apple Music', 1800);
    return true;
  }
  centerLong() { push(embedOptions(this.link)); }
  tick() { return false; }
}

function embedOptions(link) {
  const saved = lib.links().find((l) => l.embed === link.embed);
  return new ListView('Options', () => [
    saved
      ? { label: 'Remove from Saved', danger: true, onSelect: async () => { await lib.removeLink(saved.id); toast('Removed'); pop(); } }
      : { label: 'Save to My Apple Music', onSelect: async () => { await lib.addLink(link); toast('Saved'); pop(); } },
    { label: 'Open in Apple Music App', arrow: true, onSelect: () => window.open(link.url, '_blank', 'noopener') }
  ]);
}

function openEmbed(link) { push(new EmbedView(link)); }

function catalogSearch(q) {
  const view = new ListView(`“${q}”`, [info('Searching…')], { filter: true });
  push(view);
  searchCatalog(q).then((r) => {
    const items = [];
    if (r.songs.length) items.push(section('Songs'));
    r.songs.forEach((s, i) => items.push({
      key: `s${i}`, label: s.title, sub: s.artist, detail: s.duration ? fmtTime(s.duration) : '', art: urlArt(s.art, s.album, 'thumb'),
      onSelect: () => openEmbed({ ...s.link, name: s.title, sub: s.artist, art: s.art }),
      onLong: () => push(new ListView('Options', [
        { label: 'Play in Apple Player', onSelect: () => replaceTop(new EmbedView({ ...s.link, name: s.title, sub: s.artist, art: s.art })) },
        ...(s.preview ? [{ label: 'Play 30-sec Preview with Ring', onSelect: () => { player.playList([s.preview], 0); replaceTop(new NowPlayingView()); } }] : []),
        { label: 'Save to My Apple Music', onSelect: async () => { await lib.addLink({ ...s.link, name: s.title, sub: s.artist, art: s.art }); toast('Saved'); pop(); } }
      ]))
    }));
    if (r.albums.length) items.push(section('Albums'));
    r.albums.forEach((a, i) => items.push({
      key: `a${i}`, label: a.title, sub: [a.artist, a.year].filter(Boolean).join(' · '), art: urlArt(a.art, a.title, 'thumb'), arrow: true,
      onSelect: () => openEmbed({ ...a.link, name: a.title, sub: a.artist, art: a.art }),
      onLong: () => push(embedOptions({ ...a.link, name: a.title, sub: a.artist, art: a.art }))
    }));
    view.source = items.length ? items : [info('No matches', 'Try another search')];
    view.render();
  }).catch((err) => {
    console.warn(err);
    view.source = [info('Couldn’t reach Apple Music', `Details: ${err?.message || err}`)];
    view.render();
  });
}

function addAppleLink() {
  ask({
    title: 'Add from Apple Music', label: 'Paste a song, album or playlist link', placeholder: 'https://music.apple.com/…', ok: 'Add', type: 'url',
    note: 'In the Apple Music app, tap ••• or Share → Copy Link on any song, album or playlist (including your own playlists), then paste it here.'
  }, async (value) => {
    const link = appleEmbed(value);
    if (!link) { toast('That isn’t an Apple Music link', 2400); return; }
    await lib.addLink({ ...link, name: link.name.replace(/\b\w/g, (c) => c.toUpperCase()), sub: link.kind[0].toUpperCase() + link.kind.slice(1) });
    toast('Saved to My Apple Music');
  });
}

function myAppleMusicView() {
  return new ListView('My Apple Music', () => {
    const saved = lib.links();
    return [
      { key: '__add', label: 'Add a Link…', sub: 'Your playlists, albums or songs', arrow: true, onSelect: addAppleLink },
      ...saved.map((l) => ({
        key: l.id, label: l.name, sub: l.sub || l.kind, art: l.art !== undefined ? urlArt(l.art, l.name, 'thumb') : undefined, arrow: true,
        onSelect: () => openEmbed(l),
        onLong: () => push(embedOptions(l))
      })),
      ...(saved.length ? [] : [info('Nothing saved yet', 'Hold the center button on a search result to save it')])
    ];
  }, { filter: true });
}

function embedMenuItems() {
  return [
    { key: 'esearch', label: 'Search Apple Music…', arrow: true, onSelect: () => searchScreen('Search Apple', { placeholder: 'Song, artist or album', onSubmit: catalogSearch }) },
    { key: 'emine', label: 'My Apple Music', sub: 'Saved songs, albums & playlists', arrow: true, onSelect: () => push(myAppleMusicView()) },
    info('Plays in Apple’s player.', 'Full songs when signed in to Apple Music; otherwise 30-second clips.')
  ];
}

class AppleMusicView extends ListView {
  constructor() {
    super('Apple Music', () => {
      const items = [];
      if (!apple.isSetUp()) {
        // No Apple developer account: use Apple's free embedded player instead.
        items.push(...embedMenuItems());
        items.push({ key: 'prev', label: 'Quick Previews…', sub: '30 seconds · works with the ring', arrow: true, onSelect: askPreviews });
        return items;
      } else if (!apple.isSignedIn()) {
        items.push({ key: 'signin', label: 'Sign In to Apple Music', arrow: true, onSelect: appleSignIn });
        items.push(info('Use your own Apple Music', 'subscription to play full songs here'));
      } else {
        items.push(
          { key: 'search', label: 'Search Apple Music…', arrow: true, onSelect: () => searchScreen('Search Apple', { placeholder: 'Song, artist or album', onSubmit: (q) => push(appleSearch(q)) }) },
          { key: 'pl', label: 'Your Playlists', arrow: true, onSelect: () => push(asyncList('Your Playlists', apple.libraryPlaylists, collectionItems)) },
          { key: 'al', label: 'Your Albums', arrow: true, onSelect: () => push(asyncList('Your Albums', apple.libraryAlbums, collectionItems)) },
          { key: 'so', label: 'Your Songs', arrow: true, onSelect: () => push(asyncList('Your Songs', apple.librarySongs, appleSongItems)) },
          { key: 'rp', label: 'Recently Played', arrow: true, onSelect: () => push(asyncList('Recently Played', apple.recentlyPlayed, collectionItems)) },
          { key: 'out', label: 'Sign Out', arrow: true, onSelect: () => push(confirmView('Sign out of Apple Music on this device?', 'Sign Out', async () => { await apple.signOut(); try { localStorage.removeItem('pd.apple'); } catch { /* ignore */ } pop(); })) }
        );
      }
      items.push({ key: 'prev', label: 'Free Song Previews…', sub: '30 seconds · no sign-in', arrow: true, onSelect: askPreviews });
      return items;
    });
  }
  mount() {
    // Load Apple's player early so the sign-in window opens right away when tapped.
    if (apple.isSetUp()) apple.load().then(() => this.render()).catch(() => {});
  }
}

/* ---------------- Color & style ---------------- */
function applyCurrentSkin() { skins.applySkin(device, settings.theme, settings.custom); }

function colorView() {
  return new ListView('Color & Style', () => [
    { key: 'candy', label: 'Candy Colors', sub: 'See-through plastic', arrow: true, onSelect: () => push(skinList('Candy Colors', skins.CANDY)) },
    { key: 'retro', label: 'Retro Vibes', sub: 'Chrome, neon, wood & more', arrow: true, onSelect: () => push(skinList('Retro Vibes', skins.RETRO)) },
    { key: 'custom', label: 'Custom Color…', sub: 'Pick any color', arrow: true, onSelect: openCustomColor },
    info(`Now using: ${skins.nameOf(settings.theme)}`)
  ]);
}

function skinList(title, list) {
  const v = new ListView(title, () => list.map((s) => ({
    key: s.id, label: s.name, sub: s.sub, check: settings.theme === s.id,
    onSelect: (_, view) => { settings.theme = s.id; saveSettings(); applyCurrentSkin(); view.render(); toast(`${s.name} is on`); }
  })), {
    sel: Math.max(0, list.findIndex((s) => s.id === settings.theme)),
    // Spinning through the list previews each style; leaving without choosing puts yours back.
    onMove: (it) => skins.applySkin(device, it.key, settings.custom)
  });
  v.unmount = () => applyCurrentSkin();
  return v;
}

const SWATCHES = ['#ff5fa8', '#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#00c7be', '#30b0ff', '#5856d6', '#af52de', '#8e8e93', '#1c1c1e', '#f2f2f7'];

function openCustomColor() {
  const c = { ...skins.DEFAULT_CUSTOM, ...(settings.custom || {}) };
  const body = h('input', { type: 'color', class: 'swatch-input', value: c.body, 'aria-label': 'Body color' });
  const acc = h('input', { type: 'color', class: 'swatch-input', value: c.accent, 'aria-label': 'Highlight color' });
  const clear = h('input', { type: 'range', class: 'slider', min: '0', max: '90', step: '1', value: String(c.clear), 'aria-label': 'See-through amount' });
  const current = () => ({ body: body.value, accent: acc.value, clear: Number(clear.value) });
  const preview = () => skins.applySkin(device, 'custom', current());
  [body, acc, clear].forEach((i) => i.addEventListener('input', preview));
  const chips = (input) => h('div', { class: 'chips' }, ...SWATCHES.map((col) => {
    const b = h('button', { type: 'button', class: 'chip', 'aria-label': `Use ${col}` });
    b.style.setProperty('--chip', col);
    b.addEventListener('click', () => { input.value = col; preview(); });
    return b;
  }));
  let saved = false;
  const save = h('button', { type: 'button', class: 'btn', text: 'Use This Color' });
  save.addEventListener('click', () => {
    settings.custom = current();
    settings.theme = 'custom';
    saveSettings();
    saved = true;
    closeSheet();
    toast('Custom color is on');
    top().refresh();
  });
  openSheet('Custom Color', [
    h('div', { class: 'pick' }, h('span', { class: 'pick-label', text: 'Body' }), body), chips(body),
    h('div', { class: 'pick' }, h('span', { class: 'pick-label', text: 'Highlight' }), acc), chips(acc),
    h('label', { class: 'pick' }, h('span', { class: 'pick-label', text: 'See-through' }), clear),
    save
  ], () => { if (!saved) applyCurrentSkin(); }, { light: true });
  preview();
}

/* ---------------- Sheet (text entry & embeds) ---------------- */
let sheetClose = null;
function openSheet(title, content, onClose, { light = false } = {}) {
  $('sheet').classList.toggle('light', light);
  $('sheet-title').textContent = title;
  $('sheet-body').replaceChildren(...content);
  $('sheet').hidden = false;
  sheetClose = onClose || null;
}
function closeSheet() {
  $('sheet').hidden = true;
  $('sheet-body').replaceChildren();
  const fn = sheetClose;
  sheetClose = null;
  if (fn) fn();
}
$('sheet-close').addEventListener('click', closeSheet);
$('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) closeSheet(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) { e.stopImmediatePropagation(); closeSheet(); } }, true);

function ask(opts, onOk) {
  const input = h('input', { class: 'field', type: opts.type || 'text', placeholder: opts.placeholder || '', 'aria-label': opts.label, autocomplete: 'off', autocapitalize: opts.type === 'url' ? 'off' : 'sentences', spellcheck: 'false', enterkeyhint: 'done' });
  if (opts.value) input.value = opts.value;
  const extra = opts.extra ? h('input', { class: 'field', type: 'text', placeholder: opts.extra.placeholder || '', 'aria-label': opts.extra.label, autocomplete: 'off' }) : null;
  const submit = (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) { input.focus(); return; }
    closeSheet();
    onOk(v, extra ? extra.value : undefined);
  };
  const form = h('form', { class: 'ask', novalidate: true },
    h('label', { class: 'ask-label' }, opts.label, input),
    extra ? h('label', { class: 'ask-label' }, opts.extra.label, extra) : null,
    opts.note ? h('p', { class: 'sheet-note', text: opts.note }) : null,
    h('button', { class: 'btn', type: 'submit', text: opts.ok || 'OK' }));
  form.addEventListener('submit', submit);
  openSheet(opts.title, [form]);
  // iPhones only show the keyboard if focus happens during the tap itself, so focus right away.
  input.focus();
  setTimeout(() => { if (document.activeElement !== input) input.focus(); }, 60);
}

/* ---------------- Add music ---------------- */
const folderInput = $('folder-input');
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const canPickFolder = !isIOS && 'webkitdirectory' in folderInput;
function openFolderPicker() {
  folderInput.value = '';
  folderInput.click();
}
folderInput.addEventListener('change', () => { if (folderInput.files?.length) runImport(folderInput.files); });

function openFilePicker() {
  fileInput.value = '';
  fileInput.click();
}
fileInput.addEventListener('change', () => { if (fileInput.files?.length) runImport(fileInput.files); });

class ImportView extends View {
  constructor() {
    super('Adding Music');
    this.el.classList.add('import');
    this.msg = h('div', { class: 'imp-msg', text: 'Reading your songs…' });
    this.fill = h('div', { class: 'bar-fill' });
    this.file = h('div', { class: 'imp-file' });
    this.done = false;
    this.el.append(icon('note', 'imp-icon'), this.msg, h('div', { class: 'bar' }, this.fill), this.file);
  }
  progress({ done, total, current }) {
    this.msg.textContent = `Adding ${Math.min(done + 1, total)} of ${total}…`;
    this.fill.style.width = `${total ? (done / total) * 100 : 0}%`;
    this.file.textContent = current;
  }
  finish(r) {
    this.done = true;
    this.fill.style.width = '100%';
    const bits = [`Added ${r.added} song${r.added === 1 ? '' : 's'}`];
    if (r.skipped) bits.push(`${r.skipped} already here`);
    if (r.unsupported) bits.push(`${r.unsupported} can’t play in this browser`);
    if (r.ignored) bits.push(`${r.ignored} not music`);
    this.msg.textContent = bits.join(' · ');
    this.file.textContent = 'Press the center button to continue';
  }
  fail(err) {
    this.done = true;
    this.msg.textContent = 'Something went wrong while saving.';
    this.file.textContent = /quota/i.test(String(err)) ? 'Your device is out of space for this site.' : 'Please try again.';
  }
  center() { if (this.done) { pop(); if (lib.count()) push(musicView()); } }
  button(z) { if (z === 'menu' && !this.done) return true; return false; }
}

let importing = false;
async function runImport(files) {
  if (importing) return;
  importing = true;
  sound.unlock();
  const v = push(new ImportView());
  try {
    const r = await lib.importFiles(files, (p) => v.progress(p));
    v.finish(r);
  } catch (err) {
    console.error(err);
    v.fail(err);
  } finally {
    importing = false;
  }
}

// Drag and drop on computers
window.addEventListener('dragover', (e) => { e.preventDefault(); device.classList.add('drop'); });
window.addEventListener('dragleave', (e) => { if (e.target === document.documentElement || !e.relatedTarget) device.classList.remove('drop'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  device.classList.remove('drop');
  if (e.dataTransfer?.files?.length) runImport(e.dataTransfer.files);
});

/* ---------------- Extras: clock, alarm, stopwatch, game ---------------- */
function fmtAlarm(a) {
  const d = new Date();
  d.setHours(a.h, a.m, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

class ClockView extends View {
  constructor() {
    super('Clock');
    this.el.classList.add('clock');
    this.time = h('div', { class: 'clk-time' });
    this.date = h('div', { class: 'clk-date' });
    this.alarm = h('div', { class: 'clk-alarm' });
    this.el.append(this.time, this.date, this.alarm, h('div', { class: 'hint', text: 'Press center to set the alarm' }));
    this.update();
  }
  update() {
    const d = new Date();
    this.time.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    this.date.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
    this.alarm.textContent = settings.alarm.on ? `⏰ Alarm ${fmtAlarm(settings.alarm)}` : 'Alarm off';
  }
  mount() { this.update(); this.timer = setInterval(() => this.update(), 1000); }
  unmount() { clearInterval(this.timer); }
  center() { push(alarmView()); }
}

function alarmView() {
  return new ListView('Alarm', () => [
    { key: 'on', label: 'Alarm', detail: settings.alarm.on ? 'On' : 'Off', onSelect: (_, v) => { settings.alarm.on = !settings.alarm.on; saveSettings(); v.render(); } },
    { key: 'time', label: 'Time', detail: fmtAlarm(settings.alarm), arrow: true, onSelect: () => push(new TimeSetView()) },
    { key: 'sound', label: 'Wake Up To', detail: settings.alarm.sound === 'music' ? 'Shuffle Music' : 'Chime', onSelect: (_, v) => { settings.alarm.sound = settings.alarm.sound === 'music' ? 'chime' : 'music'; saveSettings(); v.render(); } },
    info('Keep PocketMP3 open', 'Alarms only ring while the app is open')
  ]);
}

class TimeSetView extends View {
  constructor() {
    super('Set Time');
    this.el.classList.add('timeset');
    this.mins = settings.alarm.h * 60 + settings.alarm.m;
    this.display = h('div', { class: 'clk-time' });
    this.el.append(this.display, h('div', { class: 'hint', text: 'Spin to change · Center to save' }));
    this.render();
  }
  render() { this.display.textContent = fmtAlarm({ h: Math.floor(this.mins / 60), m: this.mins % 60 }); }
  tick(d) { this.mins = (this.mins + d * 5 + 1440) % 1440; this.render(); return true; }
  button(z) {
    if (z === 'next' || z === 'prev') { this.mins = (this.mins + (z === 'next' ? 60 : -60) + 1440) % 1440; this.render(); return true; }
    return false;
  }
  center() {
    settings.alarm.h = Math.floor(this.mins / 60);
    settings.alarm.m = this.mins % 60;
    settings.alarm.on = true;
    saveSettings();
    toast(`Alarm set for ${fmtAlarm(settings.alarm)}`);
    pop();
  }
}

class AlarmRingView extends View {
  constructor() {
    super('Alarm');
    this.el.classList.add('clock', 'ringing');
    this.el.append(h('div', { class: 'clk-time', text: fmtAlarm(settings.alarm) }), h('div', { class: 'clk-date', text: 'Wake up!' }), h('div', { class: 'hint', text: 'Press center to stop' }));
  }
  mount() {
    if (settings.alarm.sound === 'music' && lib.count()) {
      player.playList(lib.allTracks().map((t) => t.id), null, { shuffle: 'songs' });
    } else {
      sound.chime();
      this.timer = setInterval(() => sound.chime(), 4000);
      this.stopTimer = setTimeout(() => clearInterval(this.timer), 120000);
    }
  }
  unmount() { clearInterval(this.timer); clearTimeout(this.stopTimer); }
  center() { pop(); }
}

let lastAlarmKey = '';
setInterval(() => {
  if (!settings.alarm.on) return;
  const d = new Date();
  const key = `${d.toDateString()} ${d.getHours()}:${d.getMinutes()}`;
  if (d.getHours() === settings.alarm.h && d.getMinutes() === settings.alarm.m && key !== lastAlarmKey) {
    lastAlarmKey = key;
    if (held) setHold(false);
    push(new AlarmRingView());
  }
}, 1000);

class StopwatchView extends View {
  constructor() {
    super('Stopwatch');
    this.el.classList.add('clock', 'stopwatch');
    this.display = h('div', { class: 'clk-time mono' });
    this.laps = h('ol', { class: 'laps' });
    this.el.append(this.display, this.laps, h('div', { class: 'hint', text: 'Center: start/stop · ⏭ lap · Hold center: reset' }));
    const saved = readJson('pd.stopwatch');
    this.acc = saved.acc || 0;
    this.started = saved.started || 0;
    this.lapTimes = saved.laps || [];
    this.render();
  }
  elapsed() { return this.acc + (this.started ? Date.now() - this.started : 0); }
  fmt(ms) {
    const cs = Math.floor(ms / 10) % 100;
    const s = Math.floor(ms / 1000);
    return `${fmtTime(s)}.${String(cs).padStart(2, '0')}`;
  }
  render() {
    this.display.textContent = this.fmt(this.elapsed());
    this.laps.replaceChildren(...this.lapTimes.map((l, i) => h('li', {}, h('span', { text: `Lap ${i + 1}` }), h('span', { text: this.fmt(l) }))).reverse());
  }
  persist() { try { localStorage.setItem('pd.stopwatch', JSON.stringify({ acc: this.acc, started: this.started, laps: this.lapTimes })); } catch { /* ignore */ } }
  mount() { this.timer = setInterval(() => this.display.textContent = this.fmt(this.elapsed()), 50); }
  unmount() { clearInterval(this.timer); }
  center() {
    if (this.started) { this.acc += Date.now() - this.started; this.started = 0; } else this.started = Date.now();
    this.persist();
    this.render();
  }
  centerLong() { this.acc = 0; this.started = 0; this.lapTimes = []; this.persist(); this.render(); toast('Reset'); }
  button(z) {
    if (z === 'next') { if (this.started) { this.lapTimes.push(this.elapsed()); this.persist(); this.render(); } return true; }
    return false;
  }
}

class GameView extends View {
  constructor() {
    super('Note Catch');
    this.el.classList.add('game');
    this.canvas = h('canvas', { class: 'game-canvas', 'aria-label': 'Note Catch game' });
    this.el.append(this.canvas);
    this.game = new NoteCatch(this.canvas);
    this.wantsAngle = true;
    this.onResize = () => this.game.resize();
  }
  colors() {
    const cs = getComputedStyle(device);
    this.game.setColors({ fg: cs.getPropertyValue('--lcd-fg').trim() || '#222', accent: cs.getPropertyValue('--accent').trim() || '#a24cff', bg: cs.getPropertyValue('--lcd-bg').trim() || '#fff' });
  }
  mount() {
    requestAnimationFrame(() => { this.game.resize(); this.colors(); });
    window.addEventListener('resize', this.onResize);
  }
  unmount() { this.game.pause(); window.removeEventListener('resize', this.onResize); }
  destroy() { this.game.stop(); }
  angle(d) { this.game.rotate(d); }
  tick(d) { this.game.rotate(d * 15); return true; }
  center() { sound.unlock(); this.game.press(); }
  button(z) {
    if (z === 'next' || z === 'prev') { this.game.rotate(z === 'next' ? 30 : -30); return true; }
    return false;
  }
}

function extrasView() {
  return new ListView('Extras', [
    { label: 'Clock', arrow: true, onSelect: () => push(new ClockView()) },
    { label: 'Alarm', arrow: true, onSelect: () => push(alarmView()) },
    { label: 'Stopwatch', arrow: true, onSelect: () => push(new StopwatchView()) },
    { label: 'Note Catch', sub: 'Game', arrow: true, onSelect: () => push(new GameView()) }
  ]);
}

/* ---------------- Settings ---------------- */
const SHUFFLE_NAMES = { off: 'Off', songs: 'Songs', albums: 'Albums' };
const REPEAT_NAMES = { off: 'Off', one: 'One', all: 'All' };
const cycle = (arr, v) => arr[(arr.indexOf(v) + 1) % arr.length];

function settingsView() {
  return new ListView('Settings', () => [
    { key: 'shuffle', label: 'Shuffle', detail: SHUFFLE_NAMES[player.state.shuffle], onSelect: (_, v) => { player.setShuffle(cycle(['off', 'songs', 'albums'], player.state.shuffle)); v.render(); } },
    { key: 'repeat', label: 'Repeat', detail: REPEAT_NAMES[player.state.repeat], onSelect: (_, v) => { player.setRepeat(cycle(['off', 'one', 'all'], player.state.repeat)); v.render(); } },
    { key: 'theme', label: 'Color & Style', detail: skins.nameOf(settings.theme), arrow: true, onSelect: () => push(colorView()) },
    { key: 'click', label: 'Ring Click Sound', detail: settings.click ? 'On' : 'Off', onSelect: (_, v) => { settings.click = !settings.click; saveSettings(); v.render(); } },
    { key: 'add', label: 'Add Music…', arrow: true, onSelect: () => openFilePicker() },
    ...(canPickFolder ? [{ key: 'folder', label: 'Add a Folder…', arrow: true, onSelect: () => openFolderPicker() }] : []),
    { key: 'backup', label: 'Back Up & Restore', sub: backupDue() ? 'Changes since your last backup' : '', detail: lastBackupText(), arrow: true, onSelect: () => push(backupView()) },
    { key: 'lib', label: 'Library & Storage', arrow: true, onSelect: () => push(storageView()) },
    { key: 'help', label: 'How to Use', arrow: true, onSelect: () => push(helpView()) },
    { key: 'about', label: 'About', arrow: true, onSelect: () => push(aboutView()) }
  ]);
}

/* ---------------- Back Up & Restore ---------------- */
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
const getNum = (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch { return 0; } };
const setNum = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* ignore */ } };

function ago(ms) {
  const d = Math.floor((Date.now() - ms) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`;
}
function lastBackupText() { const t = getNum('pd.lastBackup'); return t ? ago(t) : 'Never'; }

/** A backup is due when something changed since the last one and it's been a few days (or never). */
function backupDue() {
  if (!lib.count()) return false;
  const last = getNum('pd.lastBackup');
  const changed = getNum('pd.changedAt');
  if (!last) return lib.playlists().length > 0 || lib.links().length > 0 || lib.count() >= 5;
  return changed > last && Date.now() - last > 3 * 86400000;
}

async function doBackup() {
  try {
    const result = await backup.saveBackupFile(backup.makeBackup(settings));
    if (result === 'cancelled') { toast('Backup not saved'); return; }
    setNum('pd.lastBackup', Date.now());
    toast(result === 'shared' ? 'Choose \u201cSave to Files\u201d \u2192 iCloud Drive' : 'Backup saved to Downloads', 3000);
    top().refresh();
    stack[0].refresh();
  } catch (err) {
    console.error(err);
    toast('Couldn\u2019t make the backup', 2400);
  }
}

const backupInput = $('backup-input');
function pickBackupFile() { backupInput.value = ''; backupInput.click(); }
backupInput.addEventListener('change', async () => {
  const f = backupInput.files?.[0];
  if (!f) return;
  try {
    const data = backup.parseBackup(await f.text());
    const r = await backup.restoreBackup(data, (st) => {
      for (const k of ['theme', 'custom', 'click', 'alarm']) if (st[k] !== undefined) settings[k] = st[k];
      saveSettings();
      applyCurrentSkin();
    });
    push(restoreResultView(r));
  } catch (err) {
    toast(err.message || 'Restore failed', 3000);
  }
});

function restoreResultView(r) {
  const lines = [
    info('Restore finished', r.created ? `Backup from ${new Date(r.created).toLocaleDateString()}` : ''),
    { key: 'm', label: 'Songs matched', detail: `${r.matched} of ${r.total}` },
    { key: 'p', label: 'Playlists restored', detail: r.playlists },
    { key: 'l', label: 'Apple Music links', detail: r.links },
    { key: 's', label: 'Look & settings', detail: 'Restored' }
  ];
  if (r.missing.length) {
    lines.push(info(`${r.missing.length} song${r.missing.length === 1 ? '' : 's'} not on this device yet`, 'Add them with Add Music, then Restore again to finish their playlists'));
    lines.push({ key: 'add', label: 'Add Music\u2026', arrow: true, onSelect: () => openFilePicker() });
    r.missing.slice(0, 50).forEach((m, i) => lines.push({ key: `x${i}`, label: m, info: true }));
  }
  return new ListView('Restored', lines, { sel: 1 });
}

function backupView() {
  return new ListView('Back Up & Restore', () => {
    const persisted = backupView.persisted;
    return [
      { key: 'now', label: 'Back Up Now', sub: `Last backup: ${lastBackupText()}`, arrow: true, onSelect: doBackup },
      { key: 'restore', label: 'Restore from Backup\u2026', sub: 'Pick a PocketMP3-backup file', arrow: true, onSelect: pickBackupFile },
      info('Backs up playlists, Quick Mix, Apple Music links, play counts & your look.', 'Song files aren\u2019t included (too big) \u2014 keep your originals in Files or iCloud Drive.'),
      { key: 'safe', label: 'Keep Songs Safe', detail: persisted == null ? '\u2026' : persisted ? 'On' : 'Tap to turn on', onSelect: async (_, v) => {
        try { backupView.persisted = await navigator.storage?.persist?.(); } catch { backupView.persisted = false; }
        toast(backupView.persisted ? 'Your songs are protected from automatic cleanup' : 'iPhone said not yet \u2014 add PocketMP3 to your Home Screen', 3200);
        v.render();
      } },
      ...(isStandalone() ? [] : [{ key: 'home', label: 'Add to Home Screen', sub: 'Best protection from Safari cleanup', arrow: true, onSelect: () => push(homeScreenTip()) }])
    ];
  });
}
(async () => { try { backupView.persisted = await navigator.storage?.persisted?.(); } catch { backupView.persisted = false; } })();

function homeScreenTip() {
  return textView('Home Screen', [
    ['Why'],
    'Safari erases website storage for sites you haven\u2019t opened in about a week. PocketMP3 on your Home Screen gets its own storage that isn\u2019t erased that way.',
    ['How (iPhone)'],
    '1. Open pocketmp3.github.io in Safari.',
    '2. Tap the Share button (square with an arrow).',
    '3. Scroll down and tap \u201cAdd to Home Screen\u201d, then Add.',
    '4. From now on, open PocketMP3 from that icon.',
    'Note: the Home Screen app has its own storage, so add your songs again there once (or use Restore).'
  ]);
}

function storageView() {
  const stats = { used: '', persisted: null };
  const v = new ListView('Library & Storage', () => [
    { key: 's', label: 'Songs', detail: lib.count(), info: false },
    { key: 'a', label: 'Albums', detail: lib.albums().length },
    { key: 'r', label: 'Artists', detail: lib.artists().length },
    { key: 'u', label: 'Space Used', detail: stats.used || '…' },
    { key: 'p', label: 'Kept Safe', detail: stats.persisted == null ? '…' : (stats.persisted ? 'Yes' : 'Not yet') },
    info('Songs stay on this device only.', 'Nothing is uploaded anywhere.'),
    { key: 'wipe', label: 'Remove All Songs…', danger: true, arrow: true, onSelect: () => push(confirmView('Remove every song and playlist from this device?', 'Remove All', async () => { await lib.wipe(); player.pruneMissing(); toast('Library cleared'); pop(); })) }
  ]);
  (async () => {
    try {
      const est = await navigator.storage?.estimate?.();
      stats.used = est ? `${(est.usage / 1048576).toFixed(1)} MB` : 'Unknown';
      stats.persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
    } catch { stats.used = 'Unknown'; stats.persisted = false; }
    v.render();
  })();
  return v;
}

function textView(title, paragraphs) {
  const v = new View(title);
  v.el.classList.add('text');
  const box = h('div', { class: 'text-box', tabindex: '0' }, ...paragraphs.map((p) => (Array.isArray(p) ? h('h3', { text: p[0] }) : h('p', { text: p }))));
  v.el.append(box);
  v.tick = (d) => { box.scrollTop += d * 28; return true; };
  return v;
}

function helpView() {
  return textView('How to Use', [
    ['The ring'],
    'Slide your finger around the ring to scroll. Tap the middle button to choose. Tap MENU (top of the ring) to go back.',
    'Bottom of the ring plays or pauses. Left and right skip songs.',
    'Hold the middle button on a song for more options, like Play Next or Add to Quick Mix.',
    'You can also tap items on the screen directly.',
    ['Now Playing'],
    'Spin the ring to change the volume (on iPhone, use the side buttons). Press the middle button, then spin, to move through the song.',
    ['Hold switch'],
    'Slide HOLD at the top to lock the controls so nothing gets pressed in your pocket.',
    ['Adding music'],
    'Choose Add Music and pick song files. On iPhone, files come from the Files app. Your songs are saved only on this device.',
    'Works with MP3, M4A/AAC, Apple Lossless (ALAC), FLAC, WAV, AIFF, CAF and, on most phones, Opus and OGG. Old WMA files and songs with copy protection (DRM) can\u2019t play in browsers.',
    ['Apple Music'],
    'Sign in with your own Apple Music subscription to search and play full songs, your playlists and albums, all with the ring.',
    ['Color & Style'],
    'Settings \u2192 Color & Style has candy colors, retro looks and a custom color maker. Spin through a list to preview each look.',
    ['Keyboard'],
    'Arrow keys scroll and skip, Enter selects (hold for options), Esc goes back, Space plays or pauses, H toggles hold.'
  ]);
}

function aboutView() {
  return textView('About', [
    ['PocketMP3'],
    'A pocket music player for your own songs and Apple Music. Version 2.0.',
    'Your own music files never leave your device. PocketMP3 has no accounts of its own and no tracking.',
    'Apple Music playback uses Apple\u2019s official MusicKit and your own subscription. Free previews come from Apple\u2019s search service.',
    'PocketMP3 is an independent project and is not affiliated with or endorsed by Apple.'
  ]);
}

/* ---------------- Main menu ---------------- */
function mainMenu() {
  return new ListView('PocketMP3', () => {
    const items = [
      { key: 'music', label: 'Music', arrow: true, onSelect: () => push(musicView()) },
      { key: 'playlists', label: 'Playlists', arrow: true, onSelect: () => push(playlistsView()) }
    ];
    if (player.state.current) items.push({ key: 'np', label: 'Now Playing', arrow: true, onSelect: () => push(new NowPlayingView()) });
    items.push(
      { key: 'shuf', label: 'Shuffle Songs', onSelect: () => {
        if (!lib.count()) { toast('Add some music first'); return; }
        player.playList(lib.allTracks().map((t) => t.id), null, { shuffle: 'songs' });
        push(new NowPlayingView());
      } },
      { key: 'apple', label: 'Apple Music', arrow: true, onSelect: () => push(new AppleMusicView()) },
      { key: 'extras', label: 'Extras', arrow: true, onSelect: () => push(extrasView()) },
      { key: 'settings', label: 'Settings', arrow: true, onSelect: () => push(settingsView()) },
      { key: 'add', label: 'Add Music…', arrow: true, onSelect: () => openFilePicker() }
    );
    return items;
  }, { split: true });
}

/* ---------------- Input wiring ---------------- */
function clickSound() { if (settings.click) sound.click(); }
function pokeLocked() { toast('Hold is on — slide HOLD to unlock'); }

function handleTick(d) {
  const v = top();
  if (v.tick(d) !== false) clickSound();
}

function handleButton(zone) {
  sound.unlock();
  const v = top();
  if (v.button(zone)) return;
  if (zone === 'menu') {
    if (!pop() && player.state.current) push(new NowPlayingView());
    return;
  }
  if (zone === 'play') { player.toggle(); return; }
  if (zone === 'next') { player.next(); return; }
  if (zone === 'prev') { player.prev(); }
}

attachWheel({
  wheel: $('wheel'),
  center: $('center'),
  onTick: (d) => { if (!top().wantsAngle) handleTick(d); },
  onAngle: (_a, d) => { const v = top(); if (v.wantsAngle) v.angle(d); },
  onDragEnd: () => { const v = top(); if (v.dragEnd) v.dragEnd(); },
  onButton: handleButton,
  onCenter: () => { sound.unlock(); clickSound(); top().center(); },
  onCenterLong: () => top().centerLong(),
  isLocked: () => held,
  onLockedPoke: pokeLocked
});

attachKeys({
  onTick: handleTick,
  onButton: handleButton,
  onCenter: () => { sound.unlock(); top().center(); },
  onCenterLong: () => top().centerLong(),
  onHold: () => setHold(!held),
  enabled: () => $('sheet').hidden && !held || false
});
// Allow turning hold off from the keyboard even while held.
window.addEventListener('keydown', (e) => { if (held && e.key === 'h' && $('sheet').hidden) setHold(false); else if (held && !e.metaKey && !e.ctrlKey && $('sheet').hidden && ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'Escape'].includes(e.key)) pokeLocked(); });

/* ---------------- Player & library events ---------------- */
player.on((kind) => {
  if (kind === 'state' || kind === 'track') updateStatus();
  if (kind === 'error' && player.state.error) toast(player.state.error, 2200);
  for (const v of stack) v.onPlayer(kind);
  if (kind === 'track' && stack[0]) stack[0].refresh();
});

let watchingChanges = false;
lib.onChange(() => { if (watchingChanges) setNum('pd.changedAt', Date.now()); });

apple.on((kind) => { if (kind === 'auth') { const v = top(); if (v) v.refresh(); } });

lib.onChange(() => {
  const v = top();
  if (v) v.refresh();
  if (stack[0] && stack[0] !== v) stack[0].refresh();
});

/* ---------------- Start ---------------- */
async function start() {
  // Opened from the Home Screen icon: fill the whole screen.
  if (isStandalone()) document.documentElement.classList.add('standalone');
  applyCurrentSkin();
  updateStatus();
  try {
    await lib.load();
  } catch (err) {
    console.error(err);
    toast('Storage is blocked in this browser mode', 4000);
  }
  watchingChanges = true;
  push(mainMenu());
  await player.restore();
  try { if (localStorage.getItem('pd.apple')) apple.resume(); } catch { /* ignore */ }
  stack[0].refresh();
  // One-time tip when PocketMP3 is used in a Safari tab with songs in it.
  if (lib.count() && !isStandalone() && !getNum('pd.homeTip')) {
    setNum('pd.homeTip', Date.now());
    setTimeout(() => toast('Tip: Add PocketMP3 to your Home Screen to keep songs safe (Settings \u2192 Back Up & Restore)', 4500), 1200);
  }
  if (!lib.count()) setTimeout(() => { if (!lib.count() && !importing && stack.length === 1) toast('Welcome! Choose Add Music to begin', 3000); }, 600);
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

// For automated tests only.
window.__pd = { lib, player, stack, push, pop, settings, skins, backup };

start();
