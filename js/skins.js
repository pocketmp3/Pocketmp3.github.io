// Skins: candy colors, retro presets, and fully custom colors.

export const CANDY = [
  { id: 'grape', name: 'Grape', meta: '#2a1640' },
  { id: 'berry', name: 'Berry', meta: '#4a1030' },
  { id: 'lime', name: 'Lime', meta: '#1f3a10' },
  { id: 'tangerine', name: 'Tangerine', meta: '#4a2408' },
  { id: 'ocean', name: 'Ocean', meta: '#0b2a48' },
  { id: 'ice', name: 'Ice', meta: '#33414d' },
  { id: 'smoke', name: 'Smoke', meta: '#16161a' }
];

export const RETRO = [
  { id: 'chrome', name: 'Y2K Chrome', sub: 'Shiny silver, 2001', meta: '#5b6470' },
  { id: 'vapor', name: 'Vaporwave', sub: 'Sunset pink & cyan', meta: '#2a0b45' },
  { id: 'crt', name: 'Green Screen', sub: 'Glowing terminal', meta: '#050a06' },
  { id: 'lcd', name: 'Pocket LCD', sub: 'Olive pixels, 1989', meta: '#3d4630' },
  { id: 'wood', name: 'Woodgrain Hi-Fi', sub: '70s stereo cabinet', meta: '#3b2214' },
  { id: 'neon', name: 'Midnight Neon', sub: 'Arcade after dark', meta: '#07040f' },
  { id: 'amber', name: 'Beige Box', sub: '80s computer, amber screen', meta: '#4a4234' }
];

export const ALL = [...CANDY, ...RETRO];
const CLASSES = [...ALL.map((s) => `theme-${s.id}`), 'theme-custom'];
const CUSTOM_VARS = ['--shell', '--shell-edge', '--shell-deep', '--accent', '--accent-2', '--ring', '--ring-text', '--center',
  '--lcd-bg', '--lcd-bg-2', '--lcd-fg', '--lcd-dim', '--guts'];

export const DEFAULT_CUSTOM = { body: '#ff5fa8', accent: '#7b5cff', clear: 55 };

export function nameOf(id) {
  if (id === 'custom') return 'Custom';
  return (ALL.find((s) => s.id === id) || CANDY[0]).name;
}

/* ---------- color math ---------- */
function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return { r: 255, g: 95, b: 168 };
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
function mix(c, d, t) { return { r: clamp(c.r + (d.r - c.r) * t), g: clamp(c.g + (d.g - c.g) * t), b: clamp(c.b + (d.b - c.b) * t) }; }
const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const rgba = (c, a) => `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
const hex = (c) => `#${[c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
function lum(c) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
}

/** Builds every skin color from two picked colors and a see-through amount (0 = solid, 100 = very clear). */
export function customVars({ body, accent, clear }) {
  const b = hexToRgb(body);
  const a = hexToRgb(accent);
  const alpha = 1 - Math.max(0, Math.min(90, clear)) / 100 * 0.75;
  const light = lum(b) > 0.45;
  // Keep highlight readable with white text.
  const acc = lum(a) > 0.5 ? mix(a, BLACK, 0.35) : a;
  return {
    '--shell': rgba(b, alpha),
    '--shell-edge': rgba(mix(b, BLACK, 0.4), 0.9),
    '--shell-deep': rgba(mix(b, BLACK, 0.45), Math.min(1, alpha + 0.05)),
    '--accent': hex(acc),
    '--accent-2': hex(mix(acc, WHITE, 0.35)),
    '--ring': rgba(mix(b, BLACK, light ? 0.25 : 0.45), Math.min(1, alpha + 0.05)),
    '--ring-text': light ? 'rgba(20, 20, 30, 0.85)' : 'rgba(255, 255, 255, 0.92)',
    '--center': light ? 'rgba(255, 255, 255, 0.6)' : 'rgba(255, 255, 255, 0.28)',
    '--lcd-bg': hex(mix(b, WHITE, 0.95)),
    '--lcd-bg-2': hex(mix(b, WHITE, 0.82)),
    '--lcd-fg': hex(mix(b, BLACK, 0.85)),
    '--lcd-dim': hex(mix(mix(b, BLACK, 0.6), WHITE, 0.25)),
    '--guts': light ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.16)',
    meta: hex(mix(b, BLACK, 0.6)),
    light
  };
}

/** Applies a skin to the device element. */
export function applySkin(device, id, custom = DEFAULT_CUSTOM) {
  device.classList.remove(...CLASSES);
  for (const v of CUSTOM_VARS) device.style.removeProperty(v);
  let meta;
  if (id === 'custom') {
    const vars = customVars(custom);
    device.classList.add('theme-custom');
    device.classList.toggle('light-shell', vars.light);
    for (const v of CUSTOM_VARS) device.style.setProperty(v, vars[v]);
    meta = vars.meta;
    document.body.style.setProperty('--btn-a', vars['--accent-2']);
    document.body.style.setProperty('--btn-b', vars['--accent']);
  } else {
    const s = ALL.find((x) => x.id === id) || CANDY[0];
    device.classList.add(`theme-${s.id}`);
    device.classList.remove('light-shell');
    meta = s.meta;
    document.body.style.removeProperty('--btn-a');
    document.body.style.removeProperty('--btn-b');
  }
  document.body.dataset.theme = id;
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', meta);
}
