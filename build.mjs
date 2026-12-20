import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localDir = path.join(__dirname, 'local');
const srcPath = path.join(localDir, 'chicago-itinerary.html');
const keyPath = path.join(localDir, 'pass.key');
const outPath = path.join(__dirname, 'index.html');

if (!fs.existsSync(srcPath)) {
  console.error('Missing local/chicago-itinerary.html (gitignored local source).');
  process.exit(1);
}

let keyB64Url;
if (fs.existsSync(keyPath)) {
  keyB64Url = fs.readFileSync(keyPath, 'utf8').trim();
} else {
  keyB64Url = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(keyPath, keyB64Url + '\n', 'utf8');
  console.log('Generated new 256-bit vault key at local/pass.key');
}

const keyBuf = Buffer.from(keyB64Url, 'base64url');
if (keyBuf.length !== 32) {
  console.error('local/pass.key must decode to 32 bytes (256-bit AES key).');
  process.exit(1);
}

let rawHtml = fs.readFileSync(srcPath, 'utf8');

// Inject privacy noindex meta + PWA manifest link into decrypted inner document if not already present
if (!rawHtml.includes('name="robots"')) {
  rawHtml = rawHtml.replace(
    '<meta name="viewport"',
    '<meta name="robots" content="noindex, nofollow, noarchive" />\n  <link rel="manifest" href="./manifest.webmanifest" />\n  <link rel="apple-touch-icon" href="./icon.svg" />\n  <meta name="viewport"'
  );
}

// Encrypt with AES-256-GCM (Web Crypto format: ciphertext || 16-byte authTag)
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
const enc = Buffer.concat([cipher.update(rawHtml, 'utf8'), cipher.final()]);
const tag = cipher.getAuthTag();
const combined = Buffer.concat([enc, tag]);

const ivB64 = iv.toString('base64');
const payloadB64 = combined.toString('base64');

const shellHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="robots" content="noindex, nofollow, noarchive" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="Chicago '26" />
  <meta name="theme-color" content="#0b1526" />
  <link rel="manifest" href="./manifest.webmanifest" />
  <link rel="icon" href="./icon.svg" type="image/svg+xml" />
  <link rel="apple-touch-icon" href="./icon.svg" />
  <title>Private Travel Companion</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background:
        radial-gradient(circle at 85% 15%, rgba(212, 160, 57, 0.24), transparent 45%),
        radial-gradient(circle at 12% 85%, rgba(14, 124, 123, 0.26), transparent 48%),
        linear-gradient(155deg, #091322 0%, #152743 56%, #0f2339 100%);
      color: #f8f5ef;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .gate {
      width: 100%;
      max-width: 400px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
      backdrop-filter: blur(16px);
      -webkit-backdrop-filter: blur(16px);
      border-radius: 24px;
      padding: 28px 24px;
      text-align: center;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    }
    .gate.loading .form-wrap { display: none; }
    .ico { font-size: 38px; margin-bottom: 10px; }
    h1 { margin: 0 0 8px; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
    p { margin: 0 0 18px; font-size: 13.5px; color: rgba(248, 245, 239, 0.78); line-height: 1.5; }
    input {
      width: 100%;
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.22);
      background: rgba(9, 19, 34, 0.55);
      color: #fff;
      font-size: 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      margin-bottom: 10px;
    }
    input:focus { outline: 2px solid #d4a039; border-color: transparent; }
    button {
      width: 100%;
      padding: 12px 16px;
      border-radius: 12px;
      border: none;
      background: linear-gradient(135deg, #e6b856 0%, #d4982a 100%);
      color: #0e1624;
      font-size: 14.5px;
      font-weight: 800;
      cursor: pointer;
    }
    .err { color: #fca5a5; font-size: 12.5px; margin-top: 10px; min-height: 18px; }
  </style>
</head>
<body>
  <main class="gate loading" id="gate">
    <div class="ico" id="ico">✨</div>
    <h1 id="heading">Unlocking Companion…</h1>
    <p id="sub">Decrypting your private boarding pass locally on this device.</p>
    <form class="form-wrap" id="gateForm" autocomplete="off">
      <input id="keyInput" type="password" autocomplete="current-password" placeholder="Paste boarding-pass key…" aria-label="Boarding pass key" />
      <button id="unlockBtn" type="submit">Unlock Private Companion</button>
      <div class="err" id="errMsg"></div>
    </form>
  </main>

  <script>
  (async function () {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const IV_B64 = '${ivB64}';
    const PAYLOAD_B64 = '${payloadB64}';
    const KEY_STORAGE = 'chi26_vault_key';

    const b64ToBytes = (b64) => {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    };
    const b64UrlToBytes = (s) => {
      let b64 = s.trim().replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      return b64ToBytes(b64);
    };

    function mountApp(html) {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      document.title = parsed.title;
      document.documentElement.setAttribute('data-theme', parsed.documentElement.getAttribute('data-theme') || 'light');
      document.head.querySelectorAll('style').forEach((el) => el.remove());
      parsed.head.querySelectorAll('link[rel="preconnect"], link[rel="stylesheet"], style').forEach((el) => {
        document.head.appendChild(document.importNode(el, true));
      });
      document.body.innerHTML = '';
      Array.from(parsed.body.childNodes).forEach((node) => {
        if (node.nodeName === 'SCRIPT') return;
        document.body.appendChild(document.importNode(node, true));
      });
      parsed.body.querySelectorAll('script').forEach((oldSc) => {
        const sc = document.createElement('script');
        if (oldSc.src) sc.src = oldSc.src;
        else sc.textContent = oldSc.textContent;
        document.body.appendChild(sc);
      });
    }

    async function tryUnlock(keyStr, fromUser) {
      try {
        const rawKey = b64UrlToBytes(keyStr);
        if (rawKey.length !== 32) throw new Error('bad-len');
        const cryptoKey = await crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['decrypt']);
        const plainBuf = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: b64ToBytes(IV_B64) },
          cryptoKey,
          b64ToBytes(PAYLOAD_B64)
        );
        const html = new TextDecoder().decode(plainBuf);
        try { localStorage.setItem(KEY_STORAGE, keyStr.trim()); } catch (e) {}
        // Preserve #pass=... (and any &sync=...) in the hash so iOS Add-to-Home-Screen keeps the unlock key!
        const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
        if (!hp.get('pass')) {
          hp.set('pass', keyStr.trim());
          history.replaceState(null, '', location.pathname + location.search + '#' + hp.toString());
        }
        mountApp(html);
        return true;
      } catch (e) {
        if (fromUser) {
          document.getElementById('errMsg').textContent = 'Invalid pass key — open the full private link sent to you.';
        }
        return false;
      }
    }

    const hp = new URLSearchParams(location.hash.replace(/^#/, ''));
    const hashKey = hp.get('pass');
    let savedKey = '';
    try { savedKey = localStorage.getItem(KEY_STORAGE) || ''; } catch (e) {}

    if (hashKey && await tryUnlock(hashKey, false)) return;
    if (savedKey && await tryUnlock(savedKey, false)) return;

    // Show clean private lock screen
    const gate = document.getElementById('gate');
    gate.classList.remove('loading');
    document.getElementById('ico').textContent = '🔒';
    document.getElementById('heading').textContent = 'Private Travel Companion';
    document.getElementById('sub').textContent = 'End-to-end encrypted in your browser. Open the private invite link or paste your pass key below.';

    const form = document.getElementById('gateForm');
    const inp = document.getElementById('keyInput');
    form.addEventListener('submit', (e) => { e.preventDefault(); tryUnlock(inp.value, true); });
  })();
  </script>
</body>
</html>
`;

fs.writeFileSync(outPath, shellHtml, 'utf8');
console.log(`Built encrypted index.html (${(shellHtml.length / 1024).toFixed(1)} KB) from local/chicago-itinerary.html`);
