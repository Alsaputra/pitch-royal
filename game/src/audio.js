// Sound, synthesised with Web Audio so the game ships no asset files: a kick is a short noise burst
// with a falling thump, a tackle is a low thud, a goal is a rising fanfare and the whistle is two
// detuned tones. The context is created on the first user gesture (browsers refuse sooner), and
// every call is a no-op when audio is unavailable, so nothing here can break the game.
export function createAudio() {
  let context = null;
  let master = null;

  function ensure() {
    if (context) return true;
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      context = new Ctor();
      master = context.createGain();
      master.gain.value = 0.22;
      master.connect(context.destination);
    } catch {
      context = null;
      return false;
    }
    return true;
  }

  function resume() {
    if (context && context.state === 'suspended') context.resume().catch(() => {});
  }
  window.addEventListener('pointerdown', () => {
    if (ensure()) resume();
  });
  window.addEventListener('keydown', () => {
    if (ensure()) resume();
  });

  function tone(frequency, endFrequency, duration, type, gain) {
    if (!ensure()) return;
    resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    if (endFrequency !== frequency) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(envelope).connect(master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  }

  function noise(duration, gain, cutoff) {
    if (!ensure()) return;
    resume();
    const now = context.currentTime;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);
    const envelope = context.createGain();
    envelope.gain.value = gain;
    source.connect(filter).connect(envelope).connect(master);
    source.start(now);
  }

  return {
    kick(power = 0.5) {
      noise(0.09, 0.5 * power + 0.25, 1800);
      tone(190, 70, 0.12, 'sine', 0.35 * power + 0.15);
    },
    thud() {
      noise(0.12, 0.4, 700);
      tone(120, 60, 0.14, 'triangle', 0.25);
    },
    goal() {
      const notes = [392, 494, 587, 784];
      notes.forEach((note, index) => {
        if (!ensure()) return;
        resume();
        const now = context.currentTime + index * 0.11;
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'square';
        oscillator.frequency.value = note;
        envelope.gain.setValueAtTime(0.0001, now);
        envelope.gain.exponentialRampToValueAtTime(0.2, now + 0.02);
        envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
        oscillator.connect(envelope).connect(master);
        oscillator.start(now);
        oscillator.stop(now + 0.36);
      });
    },
    whistle() {
      tone(2100, 1980, 0.18, 'sine', 0.22);
      tone(2240, 2100, 0.18, 'sine', 0.16);
    },
  };
}
