// Checks the Apple Music token maker produces a valid ES256 token. Run: node tests/token.mjs
import { createRequire } from 'node:module';
import { generateKeyPairSync, verify } from 'node:crypto';
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const dir = mkdtempSync(path.join(os.tmpdir(), 'tok-'));
const keyFile = path.join(dir, 'AuthKey_TEST123456.p8');
writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }));
const server = spawn('python3', ['-m', 'http.server', '8766', '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const browser = await chromium.launch();
let ok = false;
try {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:8766/tools/apple-token.html');
  await page.setInputFiles('#key', keyFile);
  await page.fill('#kid', 'ABC123DEF4');
  await page.fill('#team', 'TEAM123456');
  await page.click('button[type=submit]');
  await page.waitForSelector('#out:not([hidden])');
  const token = await page.inputValue('#token');
  const [h, p, s] = token.split('.');
  const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  const header = dec(h); const payload = dec(p);
  const good = verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  ok = good && header.alg === 'ES256' && header.kid === 'ABC123DEF4' && payload.iss === 'TEAM123456' && payload.origin[0] === 'https://pocketmp3.github.io' && payload.exp - payload.iat === 15777000 && !errs.length;
  console.log(ok ? 'PASS  token maker makes a valid signed token' : `FAIL  ${JSON.stringify({ good, header, payload, errs })}`);
} finally { await browser.close(); server.kill(); }
process.exit(ok ? 0 : 1);
