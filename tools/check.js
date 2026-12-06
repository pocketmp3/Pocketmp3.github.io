// Tries different ways of asking Apple's search, each with a never-used search so no saved answer is reused.
const out = document.getElementById('out');
const add = (cls, text, detail) => {
  const li = document.createElement('li');
  const b = document.createElement('span');
  b.className = cls;
  b.textContent = text;
  const s = document.createElement('small');
  s.textContent = detail || '';
  li.append(b, s);
  out.append(li);
};
const terms = ['beyonce', 'coldplay', 'rihanna', 'eminem', 'adele', 'queen', 'prince', 'madonna'];
const rnd = () => 20 + Math.floor(Math.random() * 180);
const variants = [
  ['A. term + entity', (t, n) => `term=${t}&entity=song&limit=${n}`],
  ['B. + country', (t, n) => `term=${t}&entity=song&limit=${n}&country=US`],
  ['C. + media', (t, n) => `term=${t}&media=music&entity=song&limit=${n}`],
  ['D. + media + country', (t, n) => `term=${t}&media=music&entity=song&limit=${n}&country=US`],
  ['E. album search', (t, n) => `term=${t}&entity=album&limit=${n}`],
  ['F. no entity', (t, n) => `term=${t}&limit=${n}`]
];

(async () => {
  add('', `Safari ${navigator.userAgent.match(/Version\/([\d.]+)/)?.[1] || '?'}`, '');
  let i = 0;
  for (const [name, q] of variants) {
    const url = `https://itunes.apple.com/search?${q(terms[i++ % terms.length], rnd())}`;
    try {
      const r = await fetch(url);
      const t = await r.text();
      const ok = r.ok && t.includes('resultCount');
      add(ok ? 'ok' : 'bad', `${ok ? 'OK' : 'FAILED'} — ${name}`, `status ${r.status}`);
    } catch (e) {
      add('bad', `FAILED — ${name}`, `${e.name}: ${e.message}`);
    }
  }
  add('', 'Done', '');
})();
