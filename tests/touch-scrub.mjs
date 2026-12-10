// Phone-like test: touch device, ring scrubs right away without pressing center.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const server = spawn('python3', ['-m', 'http.server', '8768', '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const b = await chromium.launch();
let ok = false;
try {
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto('http://127.0.0.1:8768/');
  await p.waitForSelector('.row');
  await p.setInputFiles('#file-input', [`${root}/tests/media/lagoon.mp3`, `${root}/tests/media/sunset.mp3`]);
  await p.waitForFunction(() => document.querySelector('.imp-file')?.textContent.includes('center'), null, { timeout: 20000 });
  await p.evaluate(async () => { const ids = window.__pd.lib.allTracks().map((t) => t.id); await window.__pd.player.playList(ids, 0); window.__pd.player.pause(); });
  await p.evaluate(() => { const { push } = window.__pd; });
  // Open Now Playing via the main menu
  await p.locator('#center').tap();
  await p.waitForTimeout(400);
  for (let i = 0; i < 5 && (await p.locator('#st-title').textContent()) !== 'PocketMP3'; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
  await p.locator('.view').last().locator('.row', { hasText: 'Now Playing' }).tap();
  await p.waitForTimeout(500);
  const box = await p.locator('#wheel').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2, R = box.width * 0.4;
  const t0 = await p.evaluate(() => window.__pd.player.el.currentTime);
  // Simulate a finger with touch-type pointer events via CDP
  const cdp = await ctx.newCDPSession(p);
  const pt = (deg) => ({ x: cx + R * Math.cos(deg * Math.PI / 180), y: cy + R * Math.sin(deg * Math.PI / 180) });
  let a = -90;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(a)] });
  for (let i = 0; i < 60; i++) { a += 5; await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(a)] }); await p.waitForTimeout(16); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(600);
  const t1 = await p.evaluate(() => window.__pd.player.el.currentTime);
  ok = t1 - t0 > 8 && !errs.length;
  console.log(ok ? `PASS  touch spin scrubs without pressing center (${t0.toFixed(1)} -> ${t1.toFixed(1)}s)` : `FAIL  ${t0} -> ${t1} ${errs}`);
} finally { await b.close(); server.kill(); }
process.exit(ok ? 0 : 1);
