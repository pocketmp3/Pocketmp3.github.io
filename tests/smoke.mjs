// End-to-end checks with Playwright. Run: node tests/smoke.mjs  (serves the site itself)
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { spawn } from 'node:child_process';
import { readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const media = path.join(root, 'tests', 'media');
const shots = process.env.SHOTS || path.join(root, 'tests', 'shots');
mkdirSync(shots, { recursive: true });
const PORT = 8765;
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));

let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) failures++; };

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: Number(process.env.DSF || 2) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  // Mock the free preview search so tests don't need the internet.
  await page.route('https://itunes.apple.com/search**', (route) => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ results: [
      { trackName: 'Preview Song', artistName: 'Some Band', collectionName: 'Some Album', previewUrl: `http://127.0.0.1:${PORT}/tests/media/01-sugar.mp3`, artworkUrl100: '', trackViewUrl: 'https://music.apple.com/us/album/x/1?i=2' }
    ] })
  }));

  // Stand-in for Apple's MusicKit so the Apple Music screens can be tested without a real account.
  await page.addInitScript(() => { window.__pdAppleTest = 'test-token'; });
  await page.route('https://js-cdn.music.apple.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', path: path.join(root, 'tests', 'fake-musickit.js') }));

  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForSelector('.row');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/01-empty.png` });
  ok(await page.locator('.row.sel .row-label').textContent() === 'Music', 'main menu shows Music selected');

  // Import songs
  const files = readdirSync(media).filter((f) => /\.(mp3|m4a|flac|wav)$/.test(f)).map((f) => path.join(media, f));
  await page.setInputFiles('#file-input', files);
  await page.waitForFunction(() => document.querySelector('.imp-file')?.textContent.includes('center'), null, { timeout: 30000 });
  const msg = await page.locator('.imp-msg').textContent();
  ok(/Added 9 songs/.test(msg), `import message: ${msg}`);
  await page.screenshot({ path: `${shots}/02-imported.png` });

  const lib = await page.evaluate(() => window.__pd.lib.allTracks().map((t) => ({ title: t.title, artist: t.artist, album: t.album, track: t.track, art: !!t.artId, dur: Math.round(t.duration) })));
  const by = Object.fromEntries(lib.map((t) => [t.title, t]));
  ok(by['Sugar Static']?.artist === 'The Candy Wires' && by['Sugar Static'].album === 'Neon Bubblegum' && by['Sugar Static'].art, 'MP3 ID3 tags + art read');
  ok(by['Orange Groove']?.track === 2 && by['Orange Groove'].art && by['Orange Groove'].dur === 20, 'M4A tags + art + duration read');
  ok(by['Flac Wave']?.artist === 'Mint Coast' && by['Flac Wave'].art, 'FLAC tags + art read');
  ok(by['Midnight Ride']?.artist === 'Velvet Echo', 'filename fallback for untagged WAV');
  ok(by['Sugar Static']?.dur === 40, 'MP3 duration found');

  // Center press -> Music menu
  await page.click('#center');
  await page.waitForTimeout(350);
  ok((await page.locator('#st-title').textContent()) === 'Music', 'continues to Music menu');

  // Navigate with the wheel: spin to Albums (index 3)
  const wheel = await page.locator('#wheel').boundingBox();
  const cx = wheel.x + wheel.width / 2;
  const cy = wheel.y + wheel.height / 2;
  const R = wheel.width * 0.4;
  async function home() {
    for (let i = 0; i < 8 && (await page.locator('#st-title').textContent()) !== 'PocketMP3'; i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(320);
    }
  }
  async function spin(degrees) {
    const start = -90;
    await page.mouse.move(cx + R * Math.cos(start * Math.PI / 180), cy + R * Math.sin(start * Math.PI / 180));
    await page.mouse.down();
    const steps = Math.ceil(Math.abs(degrees) / 4);
    for (let i = 1; i <= steps; i++) {
      const a = (start + (degrees * i) / steps) * Math.PI / 180;
      await page.mouse.move(cx + R * Math.cos(a), cy + R * Math.sin(a));
    }
    await page.mouse.up();
  }
  await spin(3 * 22 + 8);
  ok((await page.locator('.view:not([hidden]) .row.sel .row-label').last().textContent()) === 'Albums', 'spinning the ring moves the selection');
  await page.click('#center');
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/03-albums.png` });
  ok((await page.locator('.view').last().locator('.row').count()) === 4, '4 albums listed');

  // Open first album and play song
  await page.locator('.view').last().locator('.row', { hasText: 'Ocean Radio' }).click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/04-album.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Lagoon Drive' }).click();
  await page.waitForTimeout(900);
  ok((await page.locator('#st-title').textContent()) === 'Now Playing', 'Now Playing opens');
  const playing = await page.evaluate(() => !window.__pd.player.el.paused);
  ok(playing, 'audio is playing');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shots}/05-now-playing.png` });

  // Next / prev buttons on ring
  const nextBtn = await page.locator('.rb-next').boundingBox();
  await page.mouse.click(nextBtn.x + nextBtn.width / 2, nextBtn.y + nextBtn.height / 2);
  await page.waitForTimeout(500);
  ok((await page.locator('.np-title').textContent()) === 'Tidal Lights', 'next button skips to next song');
  const playBtn = await page.locator('.rb-play').boundingBox();
  await page.mouse.click(playBtn.x + playBtn.width / 2, playBtn.y + playBtn.height / 2);
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => window.__pd.player.el.paused), 'play button pauses');

  // Scrubbing: press center, spin forward, then back
  await page.click('#center');
  await page.waitForTimeout(200);
  const t0 = await page.evaluate(() => window.__pd.player.el.currentTime);
  await spin(300);
  await page.waitForTimeout(500);
  const t1 = await page.evaluate(() => window.__pd.player.el.currentTime);
  ok(t1 - t0 >= 8, `spinning forward scrubs ahead (${t0.toFixed(1)}s -> ${t1.toFixed(1)}s)`);
  await page.screenshot({ path: `${shots}/05b-scrub.png` });
  await spin(-200);
  await page.waitForTimeout(500);
  const t2 = await page.evaluate(() => window.__pd.player.el.currentTime);
  ok(t2 < t1 - 4, `spinning back scrubs back (${t1.toFixed(1)}s -> ${t2.toFixed(1)}s)`);
  await page.click('#center');
  await page.waitForTimeout(200);

  // Long press center -> options -> Add to Quick Mix
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.waitForTimeout(350);
  ok((await page.locator('#st-title').textContent()) === 'Options', 'long press opens song options');
  await page.screenshot({ path: `${shots}/06-options.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Add to Quick Mix' }).click();
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => window.__pd.lib.playlist('quickmix').trackIds.length === 1), 'song added to Quick Mix');

  // Hold switch blocks the wheel
  await page.click('#hold');
  await page.waitForTimeout(200);
  const before = await page.locator('#st-title').textContent();
  await page.mouse.click(cx, wheel.y + 20);
  await page.waitForTimeout(300);
  ok((await page.locator('#st-title').textContent()) === before, 'hold switch locks the controls');
  await page.screenshot({ path: `${shots}/07-hold.png` });
  await page.click('#hold');

  // Back to main menu via Menu presses
  await home();
  ok((await page.locator('#st-title').textContent()) === 'PocketMP3', 'MENU goes back to main menu');
  await page.screenshot({ path: `${shots}/08-main-with-art.png` });

  // Album shelf
  await page.evaluate(() => { const { push, stack } = window.__pd; stack[0].center(); });
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: 'Album Shelf' }).click();
  await page.waitForTimeout(400);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/09-shelf.png` });
  ok((await page.locator('.cover').count()) === 4, 'album shelf shows covers');

  // Free previews (mocked)
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Apple Music' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/10-apple-signin.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Free Song Previews' }).click();
  await page.waitForSelector('.sv-kb .key');
  await page.keyboard.type('candy');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.view >> text=Preview Song');
  ok(true, 'preview search shows results');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);

  // Apple Music (stand-in): sign in, open a playlist, play full songs with the ring
  await page.locator('.view').last().locator('.row', { hasText: 'Sign In to Apple Music' }).click();
  await page.waitForSelector('.view >> text=Your Playlists');
  ok(true, 'Apple Music sign-in shows your library menu');
  await page.screenshot({ path: `${shots}/11-apple-menu.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Your Playlists' }).click();
  await page.waitForSelector('.view >> text=Road Trip Mix');
  await page.locator('.view').last().locator('.row', { hasText: 'Road Trip Mix' }).click();
  await page.waitForSelector('.view >> text=Full Song Two');
  await page.screenshot({ path: `${shots}/12-apple-playlist.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Full Song One' }).click();
  await page.waitForTimeout(700);
  ok((await page.locator('.np-title').textContent()) === 'Full Song One', 'Apple Music song shows in Now Playing');
  ok(await page.evaluate(() => window.__pd.player.state.playing && window.__applePlayed?.[0] === 'ci.1'), 'Apple Music song plays (by catalog id)');
  ok(await page.evaluate(() => window.__pd.player.el.paused), 'local player stays quiet during Apple Music');
  await page.screenshot({ path: `${shots}/13-apple-now-playing.png` });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  ok((await page.locator('.np-title').textContent()) === 'Full Song Two', 'next button skips Apple Music song');
  await page.evaluate(() => window.MusicKit.getInstance().finish());
  await page.waitForTimeout(500);
  ok((await page.locator('.np-title').textContent()) === 'Full Song Three', 'song end moves on exactly one song');
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => !window.__pd.player.state.playing && !window.MusicKit.getInstance().isPlaying), 'play/pause works for Apple Music');
  await page.keyboard.press(' ');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.locator('.view').last().locator('.row', { hasText: 'Search Apple Music' }).click();
  await page.waitForSelector('.sv-kb .key');
  await page.keyboard.type('anything');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.view >> text=Searched Song');
  ok(await page.locator('.view').last().locator('.row.section').count() === 2, 'Apple Music search groups songs and albums');
  await page.screenshot({ path: `${shots}/14-apple-search.png` });

  // Extras: clock + game
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Extras' }).click();
  await page.waitForTimeout(300);
  await page.locator('.view').last().locator('.row', { hasText: 'Clock' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}/15-clock.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('.view').last().locator('.row', { hasText: 'Note Catch' }).click();
  await page.waitForTimeout(400);
  await page.click('#center');
  await page.waitForTimeout(2500);
  await spin(120);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shots}/16-game.png` });
  ok(await page.evaluate(() => window.__pd.stack.at(-1).game.mode === 'playing'), 'game runs');

  // Settings: color & style
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Settings' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/17-settings.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Color & Style' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/18-color-menu.png` });
  await page.locator('.view').last().locator('.row', { hasText: 'Retro Vibes' }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  ok(await page.evaluate(() => document.getElementById('device').classList.contains('theme-vapor')), 'spinning through styles previews them');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  ok(await page.evaluate(() => document.getElementById('device').classList.contains('theme-grape')), 'leaving without choosing puts the old style back');
  await page.locator('.view').last().locator('.row', { hasText: 'Retro Vibes' }).click();
  await page.waitForTimeout(300);
  await page.locator('.view').last().locator('.row', { hasText: 'Green Screen' }).click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  ok(await page.evaluate(() => document.getElementById('device').classList.contains('theme-crt')), 'retro style can be chosen');
  await page.locator('.view').last().locator('.row', { hasText: 'Custom Color' }).click();
  await page.waitForSelector('.sheet .chip');
  await page.locator('.chip').nth(5).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${shots}/19-custom-sheet.png` });
  await page.click('.sheet .btn');
  await page.waitForTimeout(300);
  ok(await page.evaluate(() => document.getElementById('device').classList.contains('theme-custom') && window.__pd.settings.custom.body === '#00c7be'), 'custom color saved');

  // Gallery of every style
  const all = ['grape', 'berry', 'lime', 'tangerine', 'ocean', 'ice', 'smoke', 'chrome', 'vapor', 'crt', 'lcd', 'wood', 'neon', 'amber', 'custom'];
  await home();
  for (const id of all) {
    await page.evaluate((id) => { window.__pd.skins.applySkin(document.getElementById('device'), id, window.__pd.settings.custom); }, id);
    await page.waitForTimeout(120);
    await page.screenshot({ path: `${shots}/skin-${id}.png` });
  }
  await page.evaluate(() => window.__pd.skins.applySkin(document.getElementById('device'), window.__pd.settings.theme, window.__pd.settings.custom));

  // Search box at the top of lists: type to narrow, ring can reach it
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Music' }).first().click();
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: /^Songs$/ }).click();
  await page.waitForTimeout(400);
  ok(await page.locator('.view').last().locator('.lsearch:not([hidden])').count() === 1, 'song list has a search box at the top');
  await page.locator('.view').last().locator('.ls-input').fill('lag');
  await page.waitForTimeout(200);
  const filtered = await page.locator('.view').last().locator('.row').allInnerTexts();
  ok(filtered.length === 1 && filtered[0].includes('Lagoon Drive'), `typing narrows the list (${filtered.length} left)`);
  await page.screenshot({ path: `${shots}/29-list-search.png` });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await page.locator('.view').last().locator('.ls-clear').click();
  await page.waitForTimeout(150);
  await page.locator('.view').last().locator('.ls-input').blur();
  ok(await page.locator('.view').last().locator('.row').count() > 5, 'clearing shows the whole list again');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(150);
  ok(await page.locator('.view').last().locator('.lsearch.sel').count() === 1, 'ring reaches the search box');
  await page.click('#center');
  await page.waitForTimeout(150);
  ok(await page.evaluate(() => document.activeElement?.classList.contains('ls-input')), 'center button opens typing in the search box');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);

  // On-screen search keyboard: ring picks letters, live match count, results
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Music' }).first().click();
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: 'Search' }).click();
  await page.waitForSelector('.sv-kb .key');
  await page.waitForTimeout(350);
  // From Q: spin down 10 keys to A... use ArrowDown (one key per step) then center.
  for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowDown');
  await page.click('#center');
  await page.waitForTimeout(150);
  ok((await page.locator('.sv-text').textContent()) === 'A', 'ring + center types a letter');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('tid');
  await page.waitForTimeout(150);
  ok((await page.locator('.sv-status').textContent()) === '1 match', 'live match count while typing');
  await page.screenshot({ path: `${shots}/28-search-keyboard.png` });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(450);
  ok((await page.locator('.view').last().innerText()).includes('Tidal Lights'), 'search results show');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  ok((await page.locator('.sv-text').textContent()) === 'tid', 'back from results keeps what you typed');

  // Playlists of your own songs
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Playlists' }).click();
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: 'New Playlist' }).click();
  await page.fill('.sheet input', 'Road Trip');
  await page.click('.sheet .btn');
  await page.waitForTimeout(700);
  ok((await page.locator('#st-title').textContent()) === 'Add Songs', 'new playlist opens the tap-to-add song list');
  await page.locator('.view').last().locator('.row', { hasText: 'Sugar Static' }).click();
  await page.waitForTimeout(250);
  await page.locator('.view').last().locator('.row', { hasText: 'Tidal Lights' }).click();
  await page.waitForTimeout(250);
  await page.locator('.view').last().locator('.row', { hasText: 'Midnight Ride' }).click();
  await page.waitForTimeout(250);
  await page.locator('.view').last().locator('.row', { hasText: 'Midnight Ride' }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${shots}/24-add-songs.png` });
  ok(await page.locator('.view').last().locator('.row .row-check').count() === 2, 'tapping checks songs on and off');
  await page.locator('.view').last().locator('.row', { hasText: 'Done' }).click();
  await page.waitForTimeout(400);
  const plText = await page.locator('.view').last().innerText();
  ok(plText.includes('Sugar Static') && plText.includes('Tidal Lights') && !plText.includes('Midnight Ride'), 'playlist shows the chosen songs');
  await page.screenshot({ path: `${shots}/25-playlist.png` });
  // Rearrange with the ring: pick up the first song, move it down one, drop it
  await page.locator('.view').last().locator('.row', { hasText: 'Rearrange Songs' }).click();
  await page.waitForTimeout(400);
  const orderBefore = await page.evaluate(() => [...window.__pd.lib.playlists()[0].trackIds]);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${shots}/26-rearrange.png` });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const orderAfter = await page.evaluate(() => [...window.__pd.lib.playlists()[0].trackIds]);
  ok(orderAfter[0] === orderBefore[1] && orderAfter[1] === orderBefore[0], 'ring rearranges playlist songs');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  ok((await page.locator('.view').last().innerText()).includes('Road Trip'), 'playlist listed under Playlists');
  await page.screenshot({ path: `${shots}/27-playlists.png` });

  // Add a whole album to the playlist (Music > Albums > hold on album)
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Music' }).first().click();
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: 'Albums' }).click();
  await page.waitForTimeout(350);
  const albumRow = page.locator('.view').last().locator('.row', { hasText: 'Ocean Radio' });
  const box = await albumRow.boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
  await page.waitForTimeout(400);
  await page.locator('.view').last().locator('.row', { hasText: 'Road Trip' }).click();
  await page.waitForTimeout(400);
  ok(await page.evaluate(() => window.__pd.lib.playlists()[0].trackIds.length === 5), 'whole album added to playlist');
  ok((await page.locator('#st-title').textContent()) === 'Albums', 'returns to Albums after adding');

  // Persistence across reload
  await page.reload();
  await page.waitForSelector('.row');
  await page.waitForTimeout(600);
  ok(await page.evaluate(() => window.__pd.lib.count() === 9), 'library survives reload');
  ok(await page.evaluate(() => document.getElementById('device').classList.contains('theme-custom')), 'custom color survives reload');
  ok(await page.evaluate(() => !!window.__pd.player.state.current), 'last song restored after reload');

  // Back Up & Restore: back up, wipe everything, re-add songs, restore -> playlists come back
  await page.waitForSelector('.row');
  await page.waitForTimeout(500);
  ok(!(await page.locator('.view').last().innerText()).includes('Back Up'), 'backup is not on the main menu');
  const plBefore = await page.evaluate(() => window.__pd.lib.playlists().map((p) => [p.name, p.trackIds.length]));
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Settings' }).click();
  await page.waitForTimeout(350);
  ok((await page.locator('.view').last().innerText()).includes('Changes since your last backup'), 'Settings shows a quiet backup reminder');
  await page.locator('.view').last().locator('.row', { hasText: 'Back Up & Restore' }).click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${shots}/30-backup.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.view').last().locator('.row', { hasText: 'Back Up Now' }).click()]);
  const backupPath = path.join(shots, 'backup.json');
  await dl.saveAs(backupPath);
  ok(/PocketMP3-backup-\d{4}-\d{2}-\d{2}\.json/.test(dl.suggestedFilename()), `backup file saved (${dl.suggestedFilename()})`);
  await page.evaluate(async () => { await window.__pd.lib.wipe(); window.__pd.player.pruneMissing(); });
  ok(await page.evaluate(() => window.__pd.lib.count() === 0 && window.__pd.lib.playlists().length === 0), 'library wiped (like clearing Safari)');
  await page.setInputFiles('#file-input', files);
  await page.waitForFunction(() => document.querySelector('.imp-file')?.textContent.includes('center'), null, { timeout: 30000 });
  await page.click('#center');
  await page.waitForTimeout(400);
  await home();
  await page.locator('.view').last().locator('.row', { hasText: 'Settings' }).click();
  await page.waitForTimeout(350);
  await page.locator('.view').last().locator('.row', { hasText: 'Back Up & Restore' }).click();
  await page.waitForTimeout(350);
  await page.setInputFiles('#backup-input', backupPath);
  await page.waitForTimeout(800);
  ok((await page.locator('#st-title').textContent()) === 'Restored', 'restore shows a summary');
  await page.screenshot({ path: `${shots}/31-restored.png` });
  const plAfter = await page.evaluate(() => window.__pd.lib.playlists().map((p) => [p.name, p.trackIds.length]));
  ok(JSON.stringify(plAfter) === JSON.stringify(plBefore), `playlists rebuilt after restore ${JSON.stringify(plAfter)}`);
  await page.setInputFiles('#backup-input', backupPath);
  await page.waitForTimeout(800);
  const plTwice = await page.evaluate(() => window.__pd.lib.playlists().map((p) => [p.name, p.trackIds.length]));
  ok(JSON.stringify(plTwice) === JSON.stringify(plBefore), 'restoring twice does not duplicate');

  ok(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors) : ''}`);

  // Desktop size screenshot
  const desk = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await desk.goto(`http://127.0.0.1:${PORT}/`);
  await desk.waitForSelector('.row');
  await desk.screenshot({ path: `${shots}/20-desktop.png` });

  // Without an Apple developer account: Apple's free embedded player
  const deskErrors = [];
  desk.on('pageerror', (e) => deskErrors.push(String(e)));
  await desk.route('https://itunes.apple.com/search**', (route) => {
    const entity = new URL(route.request().url()).searchParams.get('entity');
    const results = entity === 'album'
      ? [{ collectionName: 'Big Album', artistName: 'Big Artist', collectionViewUrl: 'https://music.apple.com/us/album/big-album/111?uo=4', artworkUrl100: '', releaseDate: '2020-01-01' }]
      : [{ trackName: 'Big Song', artistName: 'Big Artist', collectionName: 'Big Album', trackViewUrl: 'https://music.apple.com/us/album/big-song/111?i=222&uo=4', trackTimeMillis: 180000, previewUrl: `http://127.0.0.1:${PORT}/tests/media/01-sugar.mp3`, artworkUrl100: '' }];
    // Like Apple: a direct request isn't readable by other websites, but the JSONP style works.
    const cb = new URL(route.request().url()).searchParams.get('callback');
    if (cb) route.fulfill({ status: 200, contentType: 'text/javascript', body: `${cb}(${JSON.stringify({ results })});` });
    else route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ results }) });
  });
  await desk.route('https://embed.music.apple.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="font:16px sans-serif">Apple Music player stand-in</body>' }));
  await desk.locator('.view').last().locator('.row', { hasText: 'Apple Music' }).click();
  await desk.waitForTimeout(400);
  ok((await desk.locator('.view').last().textContent()).includes('Search Apple Music'), 'without Apple account, free Apple player menu shows');
  await desk.locator('.view').last().locator('.row', { hasText: 'Search Apple Music' }).click();
  await desk.waitForSelector('.sv-kb .key');
  // Type with the on-screen keys: tap B, I, G
  for (const k of ['B', 'I', 'G']) await desk.locator('.sv-kb .key', { hasText: new RegExp(`^${k}$`) }).click();
  ok((await desk.locator('.sv-text').textContent()) === 'Big', 'tapping on-screen keys types');
  await desk.locator('.sv-kb .key.go').click();
  await desk.waitForSelector('.view >> text=Big Song');
  await desk.waitForTimeout(400);
  await desk.screenshot({ path: `${shots}/21-embed-search.png` });
  await desk.locator('.view').last().locator('.row', { hasText: 'Big Song' }).click();
  await desk.waitForTimeout(600);
  const src = await desk.locator('iframe.embed-frame').getAttribute('src');
  ok(src === 'https://embed.music.apple.com/us/album/big-song/111?i=222', `song opens in Apple's player inside the screen (${src})`);
  await desk.screenshot({ path: `${shots}/22-embed-player.png` });
  await desk.keyboard.press('Escape'); await desk.waitForTimeout(350);
  await desk.keyboard.press('Escape'); await desk.waitForTimeout(350);
  await desk.keyboard.press('Escape'); await desk.waitForTimeout(350);
  await desk.locator('.view').last().locator('.row', { hasText: 'My Apple Music' }).click();
  await desk.waitForTimeout(350);
  await desk.locator('.view').last().locator('.row', { hasText: 'Add a Link' }).click();
  await desk.fill('.sheet input', 'https://music.apple.com/us/playlist/my-road-trip/pl.u-abc123XYZ');
  await desk.click('.sheet .btn');
  await desk.waitForTimeout(500);
  ok(await desk.evaluate(() => window.__pd.lib.links()[0]?.embed === 'https://embed.music.apple.com/us/playlist/my-road-trip/pl.u-abc123XYZ'), 'pasted Apple Music playlist link is saved');
  ok((await desk.locator('.view').last().textContent()).includes('My Road Trip'), 'saved playlist shows in My Apple Music');
  await desk.screenshot({ path: `${shots}/23-my-apple-music.png` });
  ok(deskErrors.length === 0, `no errors in Apple player flow ${deskErrors.join(' ')}`);
} finally {
  await browser.close();
  server.kill();
}
console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
