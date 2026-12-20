// audio.js — procedural WebAudio: a puttering prop engine, canopy wind that
// rises with speed, ring chimes, crate thuds and radio squelch. No samples.
// Starts on the first user gesture, as browsers require; M mutes.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    // Engine: two detuned saws through a lowpass, putter via LFO on gain.
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 620;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    this.oscA.connect(filter); this.oscB.connect(filter);
    filter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.putter = ctx.createOscillator(); this.putter.frequency.value = 13;
    const putterGain = ctx.createGain(); putterGain.gain.value = 0.35;
    this.putter.connect(putterGain); putterGain.connect(this.engineGain.gain);
    this.oscA.start(); this.oscB.start(); this.putter.start();
    // Wind: filtered noise.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
    const wind = ctx.createBufferSource();
    wind.buffer = buffer; wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 900; windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wind.connect(windFilter); windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
  }
  update(plane) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpm = 38 + plane.throttle * 74 + plane.speed * 0.35;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm * 0.5 + 1.5, t, 0.08);
    this.putter.frequency.setTargetAtTime(9 + plane.throttle * 17, t, 0.1);
    this.engineGain.gain.setTargetAtTime(plane.crashed ? 0 : 0.05 + plane.throttle * 0.11, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.16, plane.speed * 0.0022), t, 0.15);
  }
  blip(freq, dur = 0.16, type = 'sine', gain = 0.22, when = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }
  chime() { this.blip(880, 0.22); this.blip(1318, 0.3, 'sine', 0.18, 0.09); }
  star() { [1046, 1318, 1568].forEach((f, i) => this.blip(f, 0.2, 'triangle', 0.16, i * 0.07)); }
  radio() { this.blip(1560, 0.05, 'square', 0.05); this.blip(1240, 0.05, 'square', 0.05, 0.07); }
  thud(hard = false) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hard ? 220 : 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(hard ? 0.7 : 0.32, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (hard ? 0.7 : 0.3));
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.8);
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
