// Volume fades on the player's Web Audio gain node: sample-accurate, and they keep running while the app is minimised.
const STEPS = 16;

export class MusicFader {
  constructor(gainNode) { this.gainNode = gainNode; } // a function: the node only exists once audio is connected
  // Equal-power shape, so a fade sounds even all the way instead of dropping off at the end.
  ramp(to, seconds, { from } = {}) {
    const node = this.gainNode();
    if (!node) return Promise.resolve();
    const gain = node.gain, now = node.context.currentTime, start = from ?? gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(start, now);
    if (!(seconds > 0.02) || Math.abs(start - to) < 0.001) { gain.setValueAtTime(to, now); return Promise.resolve(); }
    for (let i = 1; i <= STEPS; i++) {
      const x = i / STEPS, shape = to > start ? Math.sin(x * Math.PI / 2) : 1 - Math.cos(x * Math.PI / 2);
      gain.linearRampToValueAtTime(i === STEPS ? to : start + (to - start) * shape, now + x * seconds);
    }
    return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
  set(value) { return this.ramp(value, 0); }
}
