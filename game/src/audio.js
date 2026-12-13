// Procedural sound for Lantern Pier: no audio files, just WebAudio tones
// shaped into splashes, plinks and a small harbour ambience. Everything is
// created lazily on the first user gesture so browsers stay happy.

let ctx = null;
let muted = false;
let ambienceTimer = null;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (muted) return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.12, slideTo = null, delay = 0) {
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, gain, filterFreq, delay = 0) {
  const ac = ensure();
  if (!ac) return;
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq;
  const amp = ac.createGain();
  amp.gain.value = gain;
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  cast() { noiseBurst(0.35, 0.05, 1800); tone(520, 0.3, 'sine', 0.04, 180); },
  splash() { noiseBurst(0.28, 0.16, 900); tone(240, 0.18, 'sine', 0.06, 90); },
  nibble() { tone(880, 0.07, 'triangle', 0.05); },
  bite() { tone(1175, 0.12, 'triangle', 0.12); tone(1568, 0.16, 'triangle', 0.1, null, 0.09); },
  hook() { noiseBurst(0.15, 0.12, 1400); tone(392, 0.14, 'square', 0.05, 587); },
  reelTick() { tone(1400 + Math.random() * 500, 0.03, 'square', 0.015); },
  strain() { tone(110, 0.2, 'sawtooth', 0.045, 82); },
  snap() { noiseBurst(0.12, 0.2, 3200); tone(700, 0.3, 'sine', 0.08, 140); },
  escape() { noiseBurst(0.4, 0.1, 700); tone(330, 0.35, 'sine', 0.06, 165); },
  catchFanfare(rarity) {
    const base = [523, 587, 659, 784];
    base.forEach((f, i) => tone(f, 0.22, 'triangle', 0.11, null, i * 0.09));
    if (rarity >= 2) [1047, 1319, 1568].forEach((f, i) => tone(f, 0.3, 'sine', 0.09, null, 0.38 + i * 0.1));
  },
  coin() { tone(1568, 0.08, 'square', 0.05); tone(2093, 0.16, 'square', 0.05, null, 0.07); },
  buy() { tone(784, 0.1, 'triangle', 0.1); tone(1047, 0.18, 'triangle', 0.1, null, 0.08); },
  denied() { tone(196, 0.18, 'square', 0.06, 147); },
  quest() { [659, 880, 1109].forEach((f, i) => tone(f, 0.2, 'triangle', 0.1, null, i * 0.08)); },
  bell() { tone(1047, 1.4, 'sine', 0.07); tone(1568, 1.1, 'sine', 0.03); },
};

// Gentle waves + the occasional gull, on a slow timer.
export function startAmbience() {
  if (ambienceTimer) return;
  const loop = () => {
    if (!muted) {
      noiseBurst(1.6, 0.028, 480);
      if (Math.random() < 0.35) tone(1500, 0.35, 'sine', 0.018, 1050, 0.4);
    }
    ambienceTimer = setTimeout(loop, 2600 + Math.random() * 2200);
  };
  loop();
}
