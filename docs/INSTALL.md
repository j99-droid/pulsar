# Install guide

Pulsar needs a computer running Linux, Windows or macOS, an internet connection, and **one of Brave, Google Chrome or Microsoft Edge** installed (used only for the Google sign-in; Edge comes with Windows).

If you'd rather not sign in, you can paste a `cookies.txt` instead; see [Signing in](#signing-in).

## Installers

Installers are attached to each [GitHub release](https://github.com/j99-droid/pulsar/releases) when one has been published. If there isn't one for your system yet, [build it from source](#build-from-source), which takes a few minutes.

### Linux

1. Download `Pulsar-<version>-linux-x86_64.AppImage`.
2. Make it executable and run it:
   ```bash
   chmod +x Pulsar-*-linux-x86_64.AppImage
   ./Pulsar-*-linux-x86_64.AppImage
   ```
3. Optional menu entry: move the file to `~/Applications/Pulsar.AppImage`, then create `~/.local/share/applications/pulsar.desktop`:
   ```ini
   [Desktop Entry]
   Type=Application
   Name=Pulsar
   Exec=/home/YOU/Applications/Pulsar.AppImage
   Terminal=false
   Categories=AudioVideo;Player;
   ```
   (Replace `YOU` with your username. Tools such as AppImageLauncher can do this for you.)

AppImages need FUSE. If it won't start with a FUSE error, install `libfuse2` (`sudo apt install libfuse2` on Debian/Ubuntu) or run it with `--appimage-extract-and-run`.

### Windows

1. Download `Pulsar-<version>-win-x64.exe` and run it.
2. Windows SmartScreen may warn that the app is from an unknown publisher, because the installer isn't code-signed. Choose **More info → Run anyway**.
3. Pick an install folder and finish. Open Pulsar from the Start menu.

### macOS

No macOS installer is published yet, and the macOS build is untested. Build it on a Mac (see below), open the `.dmg` and drag Pulsar to Applications. Because the app is unsigned, the first launch needs **right-click → Open → Open**.

## Build from source

You need [Node.js](https://nodejs.org) 22 or newer and git. Build on the system you're installing on, because the bundled ffmpeg is a native program.

```bash
git clone https://github.com/j99-droid/pulsar.git
cd pulsar
npm install
npm run dist -- --linux   # or --win, or --mac
```

The installer appears in `dist/`. To try it without installing anything, run `npm start`.

## Signing in

1. Click the account icon (or **Settings → Sign in with Google**).
2. A Brave, Chrome or Edge window opens on a separate profile. Sign in to Google there.
3. Return to Pulsar and click **Connect account**. The sign-in window closes.

Google blocks sign-ins inside embedded windows, which is why a normal browser does the login. Pulsar only reads the YouTube and Google cookies from that window, and keeps them in a local file.

**Without a browser:** under *Other sign-in options*, paste a Netscape-format `cookies.txt` exported from youtube.com (browser extensions can do this).

## Where your data lives

| System | Folder |
|---|---|
| Linux | `~/.config/yt-client` |
| Windows | `%APPDATA%\yt-client` |
| macOS | `~/Library/Application Support/yt-client` |

It holds your session cookies, settings, downloads, the song cache, the sign-in browser profile, and the yt-dlp and ffmpeg programs. Pulsar listens only on `127.0.0.1:7778` (your computer only).

## Updating

- **yt-dlp** (the part that breaks when YouTube changes): updates itself every few hours and whenever playback fails. Settings → Playback engine shows its status.
- **Pulsar:** install the new release over the old one. Your data is kept.

## Troubleshooting

- **Songs or videos skip or won't play:** this is nearly always YouTube changing something. Open Settings → Playback engine and press *Check for updates*; if it says up to date, wait a few hours and try again.
- **"Port 7778 is already in use":** another copy of Pulsar is running (look for it in your running apps or task manager) or another program uses that port.
- **Linux: "The SUID sandbox helper binary was found, but is not configured correctly":** some distributions restrict unprivileged user namespaces. Run once with `--no-sandbox` (this weakens the browser sandbox; fixing the distribution setting is better).
- **Sign-in window doesn't open:** install Brave, Chrome or Edge, or use the `cookies.txt` option.
- **First launch is slow or fails:** Pulsar is downloading yt-dlp (about 40 MB). Check your connection and start it again.
- **Reset everything:** quit Pulsar and delete the data folder above. You'll be signed out.

## Uninstall

- **Linux:** delete the AppImage and your menu entry.
- **Windows:** Settings → Apps → Pulsar → Uninstall.
- **macOS:** drag Pulsar from Applications to the Bin.

To remove your data as well, delete the data folder listed above.
