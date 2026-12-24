// İsteğe bağlı sesler: yolculuk oynarken tıkırtı, rozet açılınca çınlama. Ses dosyası yok, Web Audio ile üretilir.
// Varsayılan kapalı. Ses motoru ancak ses açıkken ve ilk gerektiğinde kurulur.
const TICK_MS = 85;

// Tıkırtının perdesi (Hz): koltuğa ne kadar güneş vuruyorsa o kadar tiz. 0 gölge, 1 tam güneş.
export const tickPitch = (v) => 420 * 2 ** (1.6 * Math.max(0, Math.min(1, v || 0)));

export function createSound({ on = false, Context = globalThis.AudioContext || globalThis.webkitAudioContext, now = () => performance.now() } = {}) {
  let enabled = on, ctx = null, lastTick = -Infinity;

  const engine = () => {
    if (!enabled || !Context) return null;
    if (!ctx) ctx = new Context();
    if (ctx.state === 'suspended') ctx.resume().catch(() => { /* tarayıcı izin vermedi: sessiz kal */ });
    return ctx;
  };
  // Tek nota: hızlı giriş, yumuşak sönüş.
  const note = (freq, { at = 0, len = 0.05, vol = 0.05, type = 'sine' } = {}) => {
    const c = engine();
    if (!c) return;
    const t0 = c.currentTime + at;
    const osc = c.createOscillator(), gain = c.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + len + 0.02);
  };

  return {
    supported: !!Context,
    get on() { return enabled; },
    set on(v) { enabled = !!v; if (!enabled && ctx) ctx.suspend().catch(() => { /* zaten kapalı */ }); },
    tick(sun) {
      if (!enabled || now() - lastTick < TICK_MS) return;
      lastTick = now();
      note(tickPitch(sun), { len: 0.045, vol: 0.04, type: 'triangle' });
    },
    badge() {
      [659.3, 830.6, 987.8].forEach((f, i) => note(f, { at: i * 0.09, len: 0.5, vol: 0.06 }));
    },
  };
}
