# Pulsar

A fast desktop client for YouTube and YouTube Music. Sign in with your own Google account, then watch, listen, read synced lyrics and download, with no ads and a playback engine that keeps itself up to date.

Runs on **Linux**, **Windows** and **macOS** (Linux is the most tested; see [status](#platform-status)).

## Features

- **Video:** your home feed, subscriptions, history, playlists, watch later, comments and notifications; chapters, captions, speed control, theatre mode, mini-player, keyboard shortcuts; SponsorBlock auto-skip; dislike counts.
- **Music:** a YouTube Music browser with search, albums, artists, radio, your library and likes; a full-screen player with a live spectrum and **synced lyrics**.
- **Instant skipping:** upcoming songs and their lyrics are fetched in the background, so skipping starts in milliseconds.
- **Fades:** adjustable fade in, fade out and pause fade.
- **Your look:** pick an accent colour that carries through the whole app, light or dark theme.
- **Downloads:** save video or audio at the quality you choose.
- **Self-repairing:** when YouTube changes break playback, Pulsar updates its yt-dlp engine on its own and retries.
- **Private by design:** everything runs on your computer. Your Google session stays in a local file and is only sent to Google.

## Install

Short version:

| System | Get it | Then |
|---|---|---|
| Linux | `Pulsar-<version>-linux-x86_64.AppImage` | `chmod +x` it and run it |
| Windows | `Pulsar-<version>-win-x64.exe` | Run the installer |
| macOS | build from source (`npm run dist -- --mac`) | Open the `.dmg` |

Step-by-step instructions, requirements, building from source and troubleshooting are in **[docs/INSTALL.md](docs/INSTALL.md)**.

On first launch Pulsar downloads yt-dlp (about 40 MB). Then click the account icon and **Sign in with Google**. A Brave, Chrome or Edge window opens for the login; come back and click **Connect account**.

## Platform status

| | Built and tested | Notes |
|---|---|---|
| Linux x64 | Yes | The author's daily system. |
| Windows x64 | Configured, **not yet tested** | Expect small rough edges; please report them. |
| macOS | Configured, **not yet tested** | Unsigned; first launch needs right-click → Open. |

## Documentation

- [Install guide](docs/INSTALL.md): all platforms, building from source, troubleshooting, uninstalling.
- [Contributing](CONTRIBUTING.md): development setup, how the code is organised, releasing.
- [Third-party notices](THIRD_PARTY_NOTICES.md): licences of everything bundled or downloaded.

## Legal

Pulsar is an independent, unofficial project. It is **not affiliated with, endorsed by, or sponsored by YouTube or Google**. "YouTube" and "YouTube Music" are trademarks of Google LLC.

Pulsar reads YouTube the way a browser does, using your own account. Using unofficial clients, and downloading content, may be restricted by YouTube's Terms of Service or by copyright law where you live. You are responsible for how you use it. It is intended for personal use with content you are allowed to access.

Pulsar's source code is released under the [MIT License](LICENSE). Installers also contain GPL-licensed ffmpeg binaries; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
