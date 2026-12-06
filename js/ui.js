// Small DOM helpers (no innerHTML, so the strict security policy stays happy).
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z',
  pause: 'M6 4.5h4.2v15H6zm7.8 0H18v15h-4.2z',
  lock: 'M7 10V7.5a5 5 0 0 1 10 0V10h1.2c.7 0 1.3.6 1.3 1.3v8.4c0 .7-.6 1.3-1.3 1.3H5.8c-.7 0-1.3-.6-1.3-1.3v-8.4c0-.7.6-1.3 1.3-1.3zm2.4 0h5.2V7.5a2.6 2.6 0 0 0-5.2 0z',
  shuffle: 'M3 6.5h3.6c1.6 0 3 .8 3.9 2.1l4.8 7c.4.6 1.1 1 1.9 1H19v-2.4l3.5 3.4-3.5 3.4v-2.4h-1.8c-1.6 0-3-.8-3.9-2.1l-4.8-7c-.4-.6-1.1-1-1.9-1H3zm16-1.6V2.5L22.5 6 19 9.4V7h-1.8c-.8 0-1.5.4-1.9 1l-1 1.4-1.4-2 1-1.5c.9-1.3 2.3-2 3.9-2zM3 17.1h3.6c.8 0 1.5-.4 1.9-1l1-1.4 1.4 2-1 1.5c-.9 1.3-2.3 2-3.9 2H3z',
  repeat: 'M5 8.5A3.5 3.5 0 0 1 8.5 5H17V2.5l3.5 3.5L17 9.5V7H8.5A1.5 1.5 0 0 0 7 8.5V11H5zm14 7a3.5 3.5 0 0 1-3.5 3.5H7v2.5L3.5 18 7 14.5V17h8.5a1.5 1.5 0 0 0 1.5-1.5V13h2z',
  note: 'M9 17.5V5.8l11-2.3v11.8a3.2 3.2 0 1 1-2-3V7.1l-7 1.5v8.9a3.2 3.2 0 1 1-2-3z',
  speaker: 'M4 9.5h3.5L12 5v14l-4.5-4.5H4z',
  speakerLoud: 'M4 9.5h3.5L12 5v14l-4.5-4.5H4zm11.2-2.6a7 7 0 0 1 0 10.2l-1.4-1.4a5 5 0 0 0 0-7.4zm2.8-2.8a11 11 0 0 1 0 15.8l-1.4-1.4a9 9 0 0 0 0-13z'
};

export function icon(name, cls = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `ico ${cls}`.trim());
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PATHS[name] || '');
  svg.append(p);
  return svg;
}

export function hueOf(str) {
  let x = 0;
  for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) >>> 0;
  return x % 360;
}

export function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const hrs = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return hrs ? `${hrs}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}
