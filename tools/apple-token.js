// Makes an Apple Music developer token (an ES256-signed JWT) entirely in this browser.
const $ = (id) => document.getElementById(id);
const MAX_AGE = 15777000; // Apple's limit: about 6 months

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlText = (s) => b64url(new TextEncoder().encode(s));

export async function makeToken({ pem, keyId, teamId, origin, now = Math.floor(Date.now() / 1000) }) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = { alg: 'ES256', kid: keyId };
  const payload = { iss: teamId, iat: now, exp: now + MAX_AGE, origin: [origin] };
  const input = `${b64urlText(JSON.stringify(header))}.${b64urlText(JSON.stringify(payload))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input));
  return { token: `${input}.${b64url(sig)}`, exp: payload.exp };
}

const form = $('form');
if (form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('err').hidden = true;
    try {
      const file = $('key').files[0];
      if (!file) throw new Error('Choose your .p8 key file first.');
      const keyId = $('kid').value.trim().toUpperCase();
      const teamId = $('team').value.trim().toUpperCase();
      if (!/^[A-Z0-9]{10}$/.test(keyId)) throw new Error('Key ID should be 10 letters/numbers.');
      if (!/^[A-Z0-9]{10}$/.test(teamId)) throw new Error('Team ID should be 10 letters/numbers.');
      const origin = new URL($('origin').value.trim()).origin;
      const { token, exp } = await makeToken({ pem: await file.text(), keyId, teamId, origin });
      $('token').value = token;
      $('exp').textContent = new Date(exp * 1000).toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
      $('out').hidden = false;
    } catch (err) {
      $('err').textContent = err.message.includes('pkcs8') || err.name === 'DataError' ? 'That key file didn’t work. Make sure it’s the .p8 file from Apple.' : err.message;
      $('err').hidden = false;
    }
  });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('token').value); $('copy').textContent = 'Copied!'; } catch { $('token').select(); }
  });
}
