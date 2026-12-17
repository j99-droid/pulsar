import { execFile } from 'node:child_process';

// YouTube player changes break older yt-dlp builds within weeks, so keep the binary current.
// Errors that a newer yt-dlp typically fixes (formats missing because challenge solving failed).
const BROKEN = /Requested format is not available|Only images are available|No video formats found|challenge solving failed|Signature solving failed/i;

export function newerVersion(latest, current) {
  if (!latest || !current) return false;
  const a = String(latest).split('.').map(Number), b = String(current).split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

const runBinary = binary => args => new Promise((resolve, reject) => {
  execFile(binary, args, { timeout: 120000 }, (error, stdout, stderr) => {
    if (error) reject(new Error(String(stderr || stdout || error.message).trim().split('\n').pop()));
    else resolve(stdout);
  });
});

async function latestRelease() {
  const r = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'yt-client' }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Update check failed (HTTP ${r.status})`);
  return (await r.json()).tag_name;
}

export class YtdlpUpdater {
  constructor({ binary, run = runBinary(binary), latest = latestRelease, enabled = () => true, onUpdated = () => {}, interval = 6 * 3600e3, cooldown = 30 * 60e3, now = Date.now } = {}) {
    Object.assign(this, { run, latest, enabled, onUpdated, interval, cooldown, now });
    this.current = null; this.newest = null;
    this.checkedAt = 0; this.updatedAt = 0; this.attemptedAt = -Infinity;
    this.error = null; this.task = null;
  }
  status() {
    return { current: this.current, latest: this.newest, updateAvailable: newerVersion(this.newest, this.current), updating: !!this.task, auto: this.enabled(), checkedAt: this.checkedAt || null, updatedAt: this.updatedAt || null, error: this.error };
  }
  async version() { this.current = (await this.run(['--version'])).trim(); return this.current; }
  // Single flight: concurrent callers share the running check/install.
  check({ install = this.enabled() } = {}) {
    if (this.task) return this.task;
    this.attemptedAt = this.now();
    this.task = (async () => {
      try {
        await this.version();
        this.newest = await this.latest();
        this.checkedAt = this.now();
        this.error = null;
        if (install && newerVersion(this.newest, this.current)) await this.install();
      } catch (e) { this.error = e.message; throw e; }
    })().finally(() => { this.task = null; });
    return this.task;
  }
  async install() {
    const before = this.current, output = await this.run(['-U']);
    await this.version();
    if (newerVersion(this.newest, this.current)) throw new Error(output.trim().split('\n').pop() || 'yt-dlp did not update');
    if (this.current !== before) { this.updatedAt = this.now(); this.onUpdated(this.current); }
  }
  // After a playback failure: update if that might fix it. True when a newer yt-dlp is now installed.
  async recover(error) {
    if (!this.enabled() || !BROKEN.test(error?.message || '')) return false;
    if (!this.task && this.now() - this.attemptedAt < this.cooldown) return false;
    const mark = this.updatedAt;
    await this.check({ install: true }).catch(() => {});
    return this.updatedAt !== mark;
  }
  start() {
    const tick = () => this.check().catch(e => console.error('yt-dlp update check:', e.message));
    setTimeout(tick, 5000).unref();
    setInterval(tick, this.interval).unref();
  }
}
