import fs from 'node:fs';
import path from 'node:path';

// yt-dlp is downloaded on first run as the standalone build (no Python needed) and then kept current by YtdlpUpdater.
export function ytdlpAsset(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return { x64: 'yt-dlp.exe', ia32: 'yt-dlp_x86.exe', arm64: 'yt-dlp_arm64.exe' }[arch];
  if (platform === 'darwin') return 'yt-dlp_macos';
  if (platform === 'linux') return { x64: 'yt-dlp_linux', arm64: 'yt-dlp_linux_aarch64', arm: 'yt-dlp_linux_armv7l' }[arch];
}

export const ytdlpFile = (dir, platform = process.platform) => path.join(dir, platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

export async function ensureYtdlp(dir, { platform = process.platform, arch = process.arch, fetcher = fetch, log = console.log } = {}) {
  const file = ytdlpFile(dir, platform);
  if (fs.existsSync(file)) return file;
  const asset = ytdlpAsset(platform, arch);
  if (!asset) throw new Error(`yt-dlp has no build for ${platform}/${arch}`);
  log(`Downloading yt-dlp (${asset})…`);
  const response = await fetcher(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, { signal: AbortSignal.timeout(180000) });
  if (!response.ok) throw new Error(`Could not download yt-dlp (HTTP ${response.status}). Check your internet connection and restart.`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length < 1e6) throw new Error('The yt-dlp download was incomplete. Restart to try again.');
  fs.mkdirSync(dir, { recursive: true });
  const temporary = file + '.part';
  fs.writeFileSync(temporary, bytes, { mode: 0o755 });
  fs.renameSync(temporary, file);
  return file;
}

// ffmpeg and ffprobe must sit side by side for yt-dlp, and a packaged app's own files are read-only, so copy them next to yt-dlp.
export function ensureFfmpeg(dir, sources) {
  fs.mkdirSync(dir, { recursive: true });
  for (const source of sources.filter(Boolean)) {
    const target = path.join(dir, path.basename(source));
    const size = fs.statSync(source).size;
    if (fs.existsSync(target) && fs.statSync(target).size === size) continue;
    fs.copyFileSync(source, target + '.part');
    fs.chmodSync(target + '.part', 0o755);
    fs.renameSync(target + '.part', target);
  }
  return dir;
}

// Packaged apps keep native binaries outside the asar archive.
export const unpacked = (file) => file && file.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
