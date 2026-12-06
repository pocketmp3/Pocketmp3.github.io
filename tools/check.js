// Tries each way PocketMP3 talks to Apple and shows what works.
const out = document.getElementById('out');
const row = (name) => { const li = document.createElement('li'); li.textContent = `${name}: checking…`; out.append(li); return li; };
const show = (li, name, ok, detail) => {
  li.replaceChildren();
  const b = document.createElement('span');
  b.className = ok ? 'ok' : 'bad';
  b.textContent = `${ok ? 'OK' : 'FAILED'} — ${name}`;
  const s = document.createElement('small');
  s.textContent = detail || '';
  li.append(b, s);
};
const violations = [];
document.addEventListener('securitypolicyviolation', (e) => violations.push(`${e.violatedDirective} ${e.blockedURI}`));
const URL1 = 'https://itunes.apple.com/search?term=drake&media=music&entity=song&limit=1&country=US';

async function direct() {
  const li = row('1. Direct search');
  try {
    const r = await fetch(URL1, { credentials: 'omit' });
    const t = await r.text();
    show(li, '1. Direct search', r.ok && t.includes('resultCount'), `status ${r.status}, ${t.length} chars`);
  } catch (e) { show(li, '1. Direct search', false, `${e.name}: ${e.message}`); }
}
async function pageStyle() {
  const li = row('1b. Page-style search');
  try {
    const r = await fetch(URL1, { credentials: 'omit', headers: { Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } });
    const t = await r.text();
    show(li, '1b. Page-style search', r.ok && t.includes('resultCount'), `status ${r.status}, ${t.length} chars`);
  } catch (e) { show(li, '1b. Page-style search', false, `${e.name}: ${e.message}`); }
}
async function directNoCountry() {
  const li = row('2. Direct search (simple)');
  try {
    const r = await fetch('https://itunes.apple.com/search?term=drake&entity=song&limit=1');
    show(li, '2. Direct search (simple)', r.ok, `status ${r.status}`);
  } catch (e) { show(li, '2. Direct search (simple)', false, `${e.name}: ${e.message}`); }
}
function jsonp() {
  const li = row('3. Script-style search');
  return new Promise((resolve) => {
    const s = document.createElement('script');
    const t = setTimeout(() => { show(li, '3. Script-style search', false, 'timed out'); resolve(); }, 10000);
    window.pdCheckCb = (d) => { clearTimeout(t); show(li, '3. Script-style search', true, `${d.resultCount} result`); resolve(); };
    s.onerror = () => { clearTimeout(t); show(li, '3. Script-style search', false, 'script failed to load'); resolve(); };
    s.src = `${URL1}&callback=pdCheckCb`;
    document.head.append(s);
  });
}
function image() {
  const li = row('4. Album art');
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { show(li, '4. Album art', true, `${img.naturalWidth}px`); resolve(); };
    img.onerror = () => { show(li, '4. Album art', false, 'image failed'); resolve(); };
    img.src = 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/51/61/f3/5161f3c4-2292-f035-eb68-6f95bbc9edd6/00602537542338.rgb.jpg/100x100bb.jpg';
  });
}
function info() {
  const li = document.createElement('li');
  li.textContent = `Info: ${navigator.userAgent} | lang ${navigator.language} | online ${navigator.onLine} | sw ${!!navigator.serviceWorker?.controller}`;
  out.append(li);
}

(async () => {
  info();
  await direct();
  await pageStyle();
  await directNoCountry();
  await jsonp();
  await image();
  const li = document.createElement('li');
  li.textContent = `Blocked by page rules: ${violations.length ? violations.join(' | ') : 'none'}`;
  out.append(li);
})();
