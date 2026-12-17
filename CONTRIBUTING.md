# Contributing

Thanks for helping. Pulsar is a small project, so changes are easy to review when they stay focused.

## Set up

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/j99-droid/pulsar.git
cd pulsar
npm install
npm start        # desktop app; dev server on http://127.0.0.1:7777
npm run server   # just the server, no window; data in ./data
npm test
```

## How it fits together

- `electron/main.js` opens the window and starts the server in the same process.
- `server.js` is a plain Express app. YouTube browsing uses `youtubei.js`; streams and downloads use yt-dlp.
- `lib/` holds the testable pieces: yt-dlp updater, binary setup, sign-in, audio cache, lyrics.
- `public/` is the front end: plain JavaScript modules and CSS, **no build step**. Edit a file and reload.
- Tests live in `test/` and use Node's built-in runner (`npm test`).

## Guidelines

- Keep the front end build-free and the dependency list short.
- Match the surrounding code's style and comment density. Add a test for logic that can be tested without a browser.
- Anything platform-specific goes behind a `process.platform` check and is covered by a test where possible.
- Never commit personal data: cookies, tokens, IP addresses, local paths. The `data/` folder is ignored for a reason.

## Releases

Versions are `YEAR.N` (for example `26.5`). To release: bump `version` in `package.json`, commit, tag `vYEAR.N`, then run `npm run dist -- --linux`, `--win` or `--mac` on that operating system and attach the outputs to a GitHub release. Installers must be built on their own platform because ffmpeg is a native binary.
