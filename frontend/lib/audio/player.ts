// Sound files decoded once (for the player, the waveform and export), and the pieces of lib/audio/sound.ts put on a Web Audio clock.
import type { SoundPiece } from "./sound";
import { gainsAt } from "./sound";

/** Peaks per second of the waveform. */
export const PEAKS_PER_SECOND = 200;
export type SoundFile = { buffer: AudioBuffer; duration: number; peaks: Float32Array[] };

const files = new Map<string, SoundFile | null>();
const loading = new Map<string, Promise<SoundFile | null>>();
const listeners = new Set<() => void>();
let decoder: OfflineAudioContext | null = null;

function peaksOf(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, channel) => {
    const data = buffer.getChannelData(channel);
    const step = buffer.sampleRate / PEAKS_PER_SECOND;
    const out = new Float32Array(Math.ceil(data.length / step));
    for (let i = 0; i < data.length; i += 1) {
      const bin = Math.floor(i / step), v = Math.abs(data[i]);
      if (v > out[bin]) out[bin] = v;
    }
    return out;
  });
}

export function loadSound(url: string): Promise<SoundFile | null> {
  let job = loading.get(url);
  if (!job) {
    decoder = decoder || new OfflineAudioContext(2, 1, 48000);
    job = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((bytes) => decoder!.decodeAudioData(bytes))
      .then((buffer) => ({ buffer, duration: buffer.duration, peaks: peaksOf(buffer) }))
      .catch(() => null)
      .then((file) => {
        files.set(url, file);
        if (!file) loading.delete(url); // a file that could not be read is tried again next time
        listeners.forEach((tell) => tell());
        return file;
      });
    loading.set(url, job);
  }
  return job;
}

export const soundFile = (url: string) => files.get(url) || null;
export const soundLength = (url: string) => files.get(url)?.duration || 0;
export function onSoundLoaded(tell: () => void) { listeners.add(tell); return () => { listeners.delete(tell); }; }

/**
 * Puts the pieces heard from scene time `from` (for `span` seconds) on the context, starting at its time `when`.
 * Returns the sources, to stop them.
 */
export function playPieces(context: BaseAudioContext, pieces: SoundPiece[], from: number, when: number, span = Infinity): AudioBufferSourceNode[] {
  const sources: AudioBufferSourceNode[] = [];
  for (const piece of pieces) {
    const file = soundFile(piece.url);
    if (!file) continue;
    const skip = Math.max(0, from - piece.at);
    const wait = Math.max(0, piece.at - from);
    const length = Math.min(piece.length - skip, span - wait, file.duration - piece.offset - skip);
    if (length <= 0.001) continue;
    const source = context.createBufferSource();
    source.buffer = file.buffer;
    // Made two-channel first: the splitter would leave a mono file's right side silent.
    const stereo = context.createGain();
    stereo.channelCount = 2;
    stereo.channelCountMode = "explicit";
    const split = context.createChannelSplitter(2);
    const merge = context.createChannelMerger(2);
    source.connect(stereo).connect(split);
    const begin = when + wait;
    for (const side of [0, 1]) {
      const gain = context.createGain();
      gain.gain.setValueAtTime(gainsAt(piece.points, skip)[side], begin);
      for (const point of piece.points) {
        if (point[0] <= skip) continue;
        gain.gain.linearRampToValueAtTime(point[side + 1], begin + Math.min(point[0] - skip, length));
        if (point[0] - skip >= length) break;
      }
      split.connect(gain, side);
      gain.connect(merge, 0, side);
    }
    merge.connect(context.destination);
    source.start(begin, piece.offset + skip, length);
    sources.push(source);
  }
  return sources;
}
