# Third-party software

Pulsar's own source code is MIT licensed (see [LICENSE](LICENSE)). It uses the following software, each under its own licence.

## Bundled in the installers

| Component | Licence | Notes |
|---|---|---|
| [Electron](https://www.electronjs.org) and Chromium | MIT, plus Chromium's third-party licences | Each installer includes `LICENSE` and `LICENSES.chromium.html`. |
| [ffmpeg](https://ffmpeg.org) and ffprobe, via [`ffmpeg-static`](https://github.com/eugeneware/ffmpeg-static) and [`ffprobe-static`](https://github.com/joshwnj/ffprobe-static) | **GPL-3.0-or-later** (static builds) | See below. |
| [express](https://expressjs.com), [youtubei.js](https://github.com/LuanRT/YouTube.js), and about 90 other npm packages | MIT, ISC, Apache-2.0, BSD-3-Clause | Full list: `npm ls --omit=dev --all`. [hls.js](https://github.com/video-dev/hls.js) is Apache-2.0. |

### ffmpeg (GPL-3.0-or-later)

The ffmpeg and ffprobe programs in the installers are unmodified static builds published by the `ffmpeg-static` (ffmpeg 6.1.1) and `ffprobe-static` packages. They are separate programs that Pulsar starts as child processes; they are not linked into Pulsar's code, which stays MIT.

Because the binaries are GPL-licensed, anyone who distributes an installer containing them must be able to provide the corresponding source:

- ffmpeg source: <https://ffmpeg.org/download.html> (version 6.1.1: <https://ffmpeg.org/releases/ffmpeg-6.1.1.tar.xz>)
- Build recipe for the binaries: <https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1>
- GPL-3.0 text: <https://www.gnu.org/licenses/gpl-3.0.txt>

## Downloaded when the app first runs

| Component | Licence | Notes |
|---|---|---|
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | The Unlicense (the standalone builds bundle further licences; see its releases) | Downloaded from yt-dlp's official GitHub releases and updated automatically. Not included in this repository or in the installers. |

## Services

- [LRCLIB](https://lrclib.net) provides synced lyrics.
- [SponsorBlock](https://sponsor.ajay.app) provides segment data (CC BY-NC-SA 4.0 for the database; the app only queries its public API).
- [Return YouTube Dislike](https://returnyoutubedislike.com) provides dislike counts.

Pulsar is not affiliated with or endorsed by YouTube, Google, or any project listed here.
