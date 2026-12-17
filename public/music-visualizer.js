export class MusicVisualizer {
  constructor(audio, canvas) {
    this.audio = audio; this.canvas = canvas;
    this.enabled = true; this.open = false; this.playing = false;
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.resize = new ResizeObserver(() => this.draw());
    this.resize.observe(canvas);
    document.addEventListener('visibilitychange', () => this.update());
    this.motion.addEventListener('change', () => this.update());
  }
  async connect() {
    if (this.failed) return;
    try {
      if (!this.context) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        this.context = new Context();
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 256;
        this.analyser.smoothingTimeConstant = 0.85;
        this.source = this.context.createMediaElementSource(this.audio);
        // Fades happen here, before anything listens, so the spectrum and lights follow them too.
        this.output = this.context.createGain();
        this.source.connect(this.output);
        this.output.connect(this.analyser);
        this.analyser.connect(this.context.destination);
        this.bins = new Uint8Array(this.analyser.frequencyBinCount);
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch { this.failed = true; }
  }
  update({ open = this.open, playing = this.playing, enabled = this.enabled } = {}) {
    this.open = open; this.playing = playing; this.enabled = enabled;
    cancelAnimationFrame(this.frame);
    this.canvas.hidden = !enabled;
    if (!open || !enabled || document.hidden) return;
    this.draw();
    if (playing && !this.motion.matches) {
      const loop = () => { this.draw(); this.frame = requestAnimationFrame(loop); };
      this.frame = requestAnimationFrame(loop);
    }
  }
  draw() {
    const { canvas } = this;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    if (this.analyser && this.playing) this.analyser.getByteFrequencyData(this.bins);
    // Theme accent (Settings → Appearance); reset on 'themechange'.
    this.colors ??= ['--accent', '--accent-tint'].map((name) => getComputedStyle(this.canvas).getPropertyValue(name).trim() || '#ff3b47');
    const gradient = ctx.createLinearGradient(0, height, width, 0);
    gradient.addColorStop(0, this.colors[0]); gradient.addColorStop(1, this.colors[1]);
    ctx.fillStyle = gradient;
    const bars = 48, gap = 4 * ratio, barWidth = Math.max(1, width / bars - gap);
    for (let i = 0; i < bars; i++) {
      const bin = Math.floor((i / bars) ** 1.6 * 96);
      const strength = this.playing && this.bins ? this.bins[bin] / 255 : 0;
      const h = Math.max(2 * ratio, strength ** 1.5 * (height - 8 * ratio));
      ctx.beginPath();
      ctx.roundRect(i * width / bars, (height - h) / 2, barWidth, h, Math.min(barWidth / 2, 3 * ratio));
      ctx.fill();
    }
  }
}
