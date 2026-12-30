// What a voice does besides its words, for Auto Lip Sync: how loud each mouth shape is spoken (the mouth opens wider) and how the pitch
// rises and falls (the head and eyebrows follow). No browser code: tools/native-test/speech.test.js runs it alone.
import { opens, type LipSync, type OwnSound, type Viseme } from "./mouth";
import { putFrames } from "./speech";

/** How loud each shape is against the others of the clip, -100 (soft) … 100 (loud), on every frame. Closed lips stay 0. */
export function sizesOf(frames: Viseme[], loudness: ArrayLike<number>, own?: OwnSound[]): number[] {
  const runs: Array<{ from: number; to: number; loud: number }> = [];
  frames.forEach((shape, f) => {
    const last = runs[runs.length - 1];
    if (last && frames[last.from] === shape) { last.to = f; last.loud = Math.max(last.loud, loudness[f]); } else runs.push({ from: f, to: f, loud: loudness[f] });
  });
  const open = runs.filter((run) => opens(frames[run.from], own) && run.loud > 0), sizes = new Array<number>(frames.length).fill(0);
  if (open.length < 2) return sizes;
  const usual = open.map((run) => run.loud).sort((a, b) => a - b)[Math.floor(open.length / 2)];
  for (const run of open) {
    // 10 dB over the usual is the loudest it shows.
    const level = Math.max(-1, Math.min(1, (20 * Math.log10(run.loud / usual)) / 10));
    sizes.fill(Math.round(level * 20) * 5, run.from, run.to + 1);
  }
  return sizes;
}

const STEP = 0.02, LOW = 70, HIGH = 450;
/** The pitch every 20 ms in Hz (0: no voice there), by how well the sound repeats itself. */
export function pitchOf(samples: Float32Array, rate: number): number[] {
  // Every second sample is enough for a voice's pitch, and four times less work.
  const r = rate / 2, x = new Float32Array(Math.floor(samples.length / 2));
  for (let i = 0; i < x.length; i += 1) x[i] = (samples[i * 2] + samples[i * 2 + 1]) / 2;
  const span = Math.round(r * 0.032), least = Math.floor(r / HIGH), most = Math.ceil(r / LOW), count = Math.floor(x.length / (r * STEP));
  const level = Array.from({ length: count }, (_, t) => { let sum = 0; const a = Math.round(t * STEP * r); for (let i = a; i < a + span && i < x.length; i += 1) sum += x[i] * x[i]; return sum; });
  const loud = [...level].sort((a, b) => a - b)[Math.floor(count * 0.95)] || 0, out = new Array<number>(count).fill(0), match = new Float32Array(most + 2);
  for (let t = 0; t < count; t += 1) {
    const a = Math.round(t * STEP * r);
    if (level[t] < loud * 0.01 || !level[t] || a + span + most + 1 >= x.length) continue;
    let best = 0;
    for (let lag = least - 1; lag <= most + 1; lag += 1) {
      let both = 0, late = 0;
      for (let i = a; i < a + span; i += 1) { both += x[i] * x[i + lag]; late += x[i + lag] * x[i + lag]; }
      match[lag] = both / Math.sqrt(level[t] * late + 1e-12);
      if (lag >= least && lag <= most && match[lag] > best) best = match[lag];
    }
    if (best < 0.55) continue;
    // The first peak nearly as good as the best: twice the time also repeats, and would read an octave low.
    for (let lag = least; lag <= most; lag += 1) if (match[lag] > best * 0.88 && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1]) { out[t] = r / lag; break; }
  }
  return out;
}

/** The rise and fall of a voice as few points [seconds, -100 … 100] with straight lines between; 0: the speaker's usual pitch, or silence. */
export function pitchLine(hz: number[]): Array<[number, number]> {
  const voiced = hz.filter(Boolean).sort((a, b) => a - b);
  if (voiced.length < 8) return [];
  const usual = voiced[Math.floor(voiced.length / 2)];
  // Semitones from the usual; a lone jump (an octave misread) is dropped by taking the middle of five.
  const raw = hz.map((one) => (one ? 12 * Math.log2(one / usual) : null));
  const clean = raw.map((one, t) => { if (one == null) return null; const near = raw.slice(Math.max(0, t - 2), t + 3).filter((v): v is number => v != null).sort((a, b) => a - b); return near[Math.floor(near.length / 2)]; });
  const level = clean.map((one) => (one == null ? 0 : Math.max(-1, Math.min(1, one / 6))));
  // Short gaps (a t, a k) are bridged; in a longer silence it comes back to rest.
  let last = -1;
  clean.forEach((one, t) => {
    if (one == null) return;
    if (last >= 0 && t - last > 1 && t - last <= 13) for (let g = last + 1; g < t; g += 1) level[g] = level[last] + ((level[t] - level[last]) * (g - last)) / (t - last);
    last = t;
  });
  // A head is slow: about a fifth of a second.
  const soft = level.map((_, t) => { let sum = 0, all = 0; for (let d = -12; d <= 12; d += 1) { const w = Math.exp(-(d * d) / 50); sum += w * (level[t + d] ?? 0); all += w; } return (sum / all) * 100; });
  // Only the points the line needs, within 4.
  const keep = new Set([0, soft.length - 1]), parts: Array<[number, number]> = [[0, soft.length - 1]];
  while (parts.length) {
    const [a, b] = parts.pop()!;
    let far = 4, at = -1;
    for (let t = a + 1; t < b; t += 1) { const off = Math.abs(soft[t] - (soft[a] + ((soft[b] - soft[a]) * (t - a)) / (b - a))); if (off > far) { far = off; at = t; } }
    if (at > 0) { keep.add(at); parts.push([a, at], [at, b]); }
  }
  return [...keep].sort((a, b) => a - b).map((t, i, all) => [t * STEP, i === 0 || i === all.length - 1 ? 0 : Math.round(soft[t])]);
}

/** The pitch track with a clip's put in from `start` to `end` (seconds): what was there goes, the rest stays. */
export function putPitch(track: LipSync["pitch"], line: Array<[number, number]>, start: number, end: number): NonNullable<LipSync["pitch"]> {
  const a = Math.round(start * 1000), b = Math.round(end * 1000);
  const made = line.map(([at, level]): [number, number] => [Math.min(b, a + Math.round(at * 1000)), level]);
  // Both ends at rest, so it does not run into another line's.
  if (made.length) { made[0] = [a, 0]; if (made[made.length - 1][0] < b) made.push([b, 0]); else made[made.length - 1] = [b, 0]; }
  return [...(track || []).filter(([at]) => at < a || at > b), ...made].sort((p, q) => p[0] - q[0]);
}

/** A clip's shapes, how loud each is, and its pitch, from frame `start` on. */
export type VoiceTrack = { frames: Viseme[]; sizes: number[]; pitch: Array<[number, number]>; start: number };
/** Only what lies between frame 0 and frame `count` of a clip that may begin before it. */
export function cutVoice(voice: VoiceTrack, count: number, fps: number): VoiceTrack {
  const from = Math.max(0, -voice.start), to = Math.max(from, Math.min(voice.frames.length, count - voice.start));
  if (from === 0 && to === voice.frames.length) return voice;
  const a = from / fps, b = to / fps;
  return {
    frames: voice.frames.slice(from, to), sizes: voice.sizes.slice(from, to), start: voice.start + from,
    pitch: voice.pitch.length ? [[0, 0], ...voice.pitch.filter(([at]) => at > a && at < b).map(([at, level]): [number, number] => [at - a, level]), [b - a, 0]] : [],
  };
}
/** A character's lip sync with a clip put in: what was there under the clip goes, the rest stays. */
export const putVoice = (lip: LipSync, voice: VoiceTrack, fps: number): LipSync => ({
  ...lip,
  keys: putFrames(lip.keys, voice.frames, voice.start, fps, voice.sizes),
  pitch: putPitch(lip.pitch, voice.pitch, voice.start / fps, (voice.start + voice.frames.length) / fps),
});
