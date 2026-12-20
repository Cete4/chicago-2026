# Chicago Winter Companion (Encrypted Static PWA)

Zero-knowledge client-side encrypted static travel companion & post-trip photo keepsake.

## How Privacy Works
- Plaintext itinerary/photos/tickets live ONLY in `local/` (gitignored, never committed).
- `node build.mjs` encrypts `local/chicago-itinerary.html` using **AES-256-GCM** with the 256-bit key in `local/pass.key` (gitignored) and writes `index.html`.
- The unlock key is passed strictly via the URL `#pass=<key>` fragment (never sent over HTTP, never logged, never indexed) and cached locally for offline PWA launches (`sw.js`).

## Rebuild & Redeploy (e.g. Post-Trip Photo Memorialization)
1. Edit `local/chicago-itinerary.html` (add trip photos, stamped memories, etc.).
2. Run `node build.mjs` (reuses `local/pass.key` so existing bookmarks & Home Screen icons update automatically!).
3. Verify zero plaintext leaks, commit `index.html` (and bump `CACHE` in `sw.js`), and push to `main`.
