/**
 * Plays the runtime's speech: s16le PCM per chunk, scheduled gapless on the shared
 * `AudioContext`'s clock. A burst starts after a short pre-roll (`shouldStartPlayback`) so the
 * first buffer is not a stutter; the listener's pace (`rate` on a frame) is applied by the
 * pitch-preserving stretcher, never by `playbackRate` (which would raise the voice); a chunk is
 * reported played only when its last buffer has finished on the audio clock; an `interrupt`
 * drops everything queued. The loudness of what plays is the being's mouth (`level()`).
 */

import { levelFromRms, rmsOf, s16leToFloat, smoothLevel } from "./speech-pcm.js";
import type { SpeechAudioFrame } from "./speech-frames.js";
import { sharedAudioContext } from "./audio-context.js";
import {
  START_LEAD_SECONDS,
  createChunkLedger,
  shouldStartPlayback
} from "./speech-playback-plan.js";
import { createTimeStretcher, needsStretch, type TimeStretcher } from "./speech-time-stretch.js";

export interface SpeechPlayerEvents {
  /** The chunk played to its end on the audio clock: report it with `talkPlayback`. */
  onChunkPlayed(chunkId: string): void;
  /** Playback went from silent to audible or back. */
  onPlayingChange?(playing: boolean): void;
}

interface Queued {
  chunkId: string;
  buffer: AudioBuffer;
}

/**
 * Analyser window for the output level (about 21 ms at 48 kHz).
 * @provenance design
 */
const ANALYSER_SAMPLES = 1024;

export class SpeechPlayer {
  private readonly context: AudioContext;
  private readonly output: GainNode;
  private readonly analyser: AnalyserNode;
  private readonly analyserSamples = new Float32Array(ANALYSER_SAMPLES);
  private readonly ledger = createChunkLedger();
  private readonly stretchers = new Map<string, TimeStretcher>();
  private readonly active = new Set<AudioBufferSourceNode>();
  private pending: Queued[] = [];
  private pendingSeconds = 0;
  private nextStart = 0;
  private generation = 0;
  private playing = false;
  private smoothed = 0;
  private silentWaiters: Array<() => void> = [];
  private disposed = false;

  constructor(private readonly events: SpeechPlayerEvents) {
    this.context = sharedAudioContext();
    this.output = this.context.createGain();
    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = ANALYSER_SAMPLES;
    this.output.connect(this.analyser);
    this.analyser.connect(this.context.destination);
  }

  /** Whether any audio is queued or sounding. */
  isPlaying(): boolean {
    return this.playing;
  }

  /** What plays now, 0..1, smoothed (the being's mouth); 0 while silent. */
  level(): number {
    if (!this.playing) {
      this.smoothed = smoothLevel(this.smoothed, 0);
      return this.smoothed < 0.01 ? 0 : this.smoothed;
    }
    this.analyser.getFloatTimeDomainData(this.analyserSamples);
    this.smoothed = smoothLevel(this.smoothed, levelFromRms(rmsOf(this.analyserSamples)));
    return this.smoothed;
  }

  /** Takes one frame of the stream; frames of a chunk arrive in order, the last is empty and closes it. */
  enqueue(frame: SpeechAudioFrame): void {
    if (this.disposed) return;
    if (this.context.state === "suspended") void this.context.resume().catch(() => {});
    const samples = this.stretched(frame);
    if (samples.length > 0 && frame.sampleRate > 0) {
      const buffer = this.context.createBuffer(1, samples.length, frame.sampleRate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      this.queue({ chunkId: frame.chunkId, buffer });
    }
    if (frame.endOfChunk) {
      this.stretchers.delete(frame.chunkId);
      if (this.ledger.closed(frame.chunkId)) this.events.onChunkPlayed(frame.chunkId);
    }
    this.startIfReady(frame.endOfChunk);
  }

  /** The runtime's `interrupt` (or the user's barge-in): everything queued and sounding is dropped, nothing is reported. */
  stop(): void {
    this.generation += 1;
    for (const source of this.active) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Already ended; nothing to stop.
      }
      source.disconnect();
    }
    this.active.clear();
    this.pending = [];
    this.pendingSeconds = 0;
    this.stretchers.clear();
    this.ledger.reset();
    this.nextStart = 0;
    this.refreshPlaying();
  }

  /** The stream is over: audio still waiting for its pre-roll starts now. */
  flush(): void {
    this.startIfReady(true);
  }

  /** Resolves once nothing is queued or sounding (what was queued plays out first). */
  waitUntilSilent(): Promise<void> {
    if (!this.playing) return Promise.resolve();
    return new Promise((resolve) => this.silentWaiters.push(resolve));
  }

  /** Stops and detaches; the shared context stays open for the next player. */
  dispose(): void {
    this.stop();
    this.disposed = true;
    this.output.disconnect();
    this.analyser.disconnect();
  }

  private stretched(frame: SpeechAudioFrame): Float32Array {
    const samples = s16leToFloat(frame.pcm);
    if (!needsStretch(frame.rate)) return samples;
    let stretcher = this.stretchers.get(frame.chunkId);
    if (!stretcher) {
      stretcher = createTimeStretcher(frame.sampleRate, frame.rate);
      this.stretchers.set(frame.chunkId, stretcher);
    }
    const body = stretcher.push(samples);
    if (!frame.endOfChunk) return body;
    const tail = stretcher.flush();
    const joined = new Float32Array(body.length + tail.length);
    joined.set(body, 0);
    joined.set(tail, body.length);
    return joined;
  }

  private queue(item: Queued): void {
    // A burst that is already sounding takes the next buffer right behind the last one.
    if (this.isSounding()) {
      this.schedule(item, this.nextStart);
      return;
    }
    this.pending.push(item);
    this.pendingSeconds += item.buffer.duration;
    this.refreshPlaying();
  }

  private isSounding(): boolean {
    return this.active.size > 0 && this.nextStart > this.context.currentTime;
  }

  private startIfReady(chunkClosed: boolean): void {
    if (this.pending.length === 0 || !shouldStartPlayback(this.pendingSeconds, chunkClosed)) return;
    let at = this.context.currentTime + START_LEAD_SECONDS;
    for (const item of this.pending) at = this.schedule(item, at);
    this.pending = [];
    this.pendingSeconds = 0;
  }

  /** Schedules `item` at `at` (or right now when that passed); returns where the next buffer starts. */
  private schedule({ chunkId, buffer }: Queued, at: number): number {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    const start = Math.max(at, this.context.currentTime);
    const generation = this.generation;
    source.onended = () => {
      if (generation !== this.generation) return;
      this.active.delete(source);
      source.disconnect();
      if (this.ledger.finished(chunkId)) this.events.onChunkPlayed(chunkId);
      this.refreshPlaying();
    };
    this.ledger.scheduled(chunkId);
    this.active.add(source);
    source.start(start);
    this.nextStart = start + buffer.duration;
    this.refreshPlaying();
    return this.nextStart;
  }

  /** Audio waiting for its pre-roll counts: the answer is about to sound. */
  private refreshPlaying(): void {
    const next = this.active.size > 0 || this.pending.length > 0;
    if (this.playing === next) return;
    this.playing = next;
    this.events.onPlayingChange?.(next);
    if (!next) {
      const waiters = this.silentWaiters;
      this.silentWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }
}
