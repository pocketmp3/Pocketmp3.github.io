# PocketMP3

A pocket music player website with a see-through candy look and a finger ring.

- Add your own songs (MP3, M4A, FLAC, WAV). They're saved **only on your device** (IndexedDB); nothing is uploaded.
- Music → Quick Mix, Playlists, Artists, Albums, Songs, Genres, Album Shelf, Search
- Now Playing with album art, progress, shuffle/repeat, lock-screen controls
- Apple Music: sign in with your own subscription to play full songs inside PocketMP3 (MusicKit on the Web). Free 30-second previews without sign-in.
- Formats: MP3, M4A/AAC, ALAC, FLAC, WAV, AIFF, CAF, plus Opus/OGG where the browser supports them
- Extras: clock, alarm, stopwatch, and the Note Catch game
- Color & Style: 7 candy colors, 7 retro looks (Y2K Chrome, Vaporwave, Green Screen, Pocket LCD, Woodgrain Hi-Fi, Midnight Neon, Beige Box) and a custom color maker
- Hold switch, works offline once installed to the Home Screen

## Turning on Apple Music
Needs an Apple Developer account and a MusicKit key. Open `tools/apple-token.html` on your own device to make a developer token
(the key never leaves the device), then put the token in `js/config.js`. Tokens last about 6 months.

No build step: plain HTML, CSS and JavaScript modules with a strict Content Security Policy.

## Run locally
    python3 -m http.server 8000

## Test
    NODE_PATH=$(npm root -g) node tests/smoke.mjs
    NODE_PATH=$(npm root -g) node tests/token.mjs

PocketMP3 is an independent project and is not affiliated with or endorsed by Apple.
