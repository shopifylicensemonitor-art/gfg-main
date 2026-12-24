/** chime.ts — short sounds made by the browser itself, so there is nothing to download. */
import type { Sound, Tone } from '@/lib/goals';

type Notes = Record<Exclude<Sound, 'goal'>, number[]>;
const TONES: Record<Tone, { wave: OscillatorType; apart: number; fade: number; volume: number; notes: Notes }> = {
  classic: { wave: 'sine', apart: 0.15, fade: 0.7, volume: 0.25, notes: { warning: [698.46, 880], alarm: [698.46, 880, 1046.5], followup: [880, 698.46] } },
  digital: { wave: 'square', apart: 0.08, fade: 0.15, volume: 0.12, notes: { warning: [1046.5, 1318.51], alarm: [1046.5, 1318.51, 1567.98, 2093], followup: [1567.98, 1318.51] } },
  melody: { wave: 'triangle', apart: 0.14, fade: 0.45, volume: 0.25, notes: { warning: [392, 493.88], alarm: [392, 493.88, 587.33, 783.99], followup: [493.88, 392] } },
};
const GOAL = { wave: 'sine' as OscillatorType, apart: 0.16, fade: 0.5, volume: 0.3, notes: [523.25, 659.25, 783.99, 1046.5] };
/** The goal and the round numbers ring for a while, so you hear them in another app. */
const RING_SECONDS = 10;

let playing: AudioContext | null = null;

export function stopChime() {
  playing?.close().catch(() => { /* already closed */ });
  playing = null;
}

/** Plays a sound. `once` is a single round, to try it out. */
export function playChime(sound: Sound, tone: Tone, once = false) {
  const Context = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Context) return;
  stopChime();
  try {
    const context = new Context();
    playing = context;
    const { wave, apart, fade, volume, notes } = sound === 'goal' ? GOAL : { ...TONES[tone], notes: TONES[tone].notes[sound] };
    const round = Math.max(notes.length * apart + fade + 0.4, 1.5);
    const rounds = !once && (sound === 'goal' || sound === 'alarm') ? Math.ceil(RING_SECONDS / round) : 1;
    let last: OscillatorNode | null = null;
    for (let r = 0; r < rounds; r += 1) {
      notes.forEach((pitch, i) => {
        const at = context.currentTime + r * round + i * apart;
        const note = context.createOscillator();
        const loudness = context.createGain();
        note.connect(loudness).connect(context.destination);
        note.type = wave;
        note.frequency.value = pitch;
        loudness.gain.setValueAtTime(0, at);
        loudness.gain.linearRampToValueAtTime(volume, at + 0.03);
        loudness.gain.exponentialRampToValueAtTime(0.001, at + fade);
        note.start(at);
        note.stop(at + fade + 0.1);
        last = note;
      });
    }
    // Browsers allow only a few of these at a time.
    if (last) (last as OscillatorNode).onended = () => { if (playing === context) stopChime(); };
  } catch {
    // Sound is blocked here.
  }
}
