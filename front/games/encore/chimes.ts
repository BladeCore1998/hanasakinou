// One quiet, decaying bell per lantern. Audio starts only after user input.
export class Chimes {
  context?: AudioContext;
  muted = false;
  setMuted(muted: boolean) { this.muted = muted; }
  unlock() {
    if (this.muted || !window.AudioContext) return;
    this.context ??= new AudioContext();
    if (this.context.state === "suspended") void this.context.resume();
  }
  ring(level: number) {
    const ctx = this.context;
    if (!ctx || this.muted) return;
    const melody = [523,659,784,880,784,587,659,1047];
    const notes = level === 8 ? melody : [melody[Math.max(0,level-1)]];
    notes.forEach((frequency,i)=>{
      const t = ctx.currentTime + i * .17;
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(.001,t);
      gain.gain.exponentialRampToValueAtTime(.1,t+.012);
      gain.gain.exponentialRampToValueAtTime(.001,t+.58);
      tone.connect(gain).connect(ctx.destination);
      tone.start(t);
      tone.stop(t+.6);
    });
  }
  close() {
    void this.context?.close();
    this.context = undefined;
  }
}
