import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAudioContextFactoryForTests } from "./audio-context.js";
import { FakeAudioContext } from "./fake-audio-context.js";
import type { SpeechAudioFrame } from "./speech-frames.js";
import { SpeechPlayer } from "./speech-player.js";

const SAMPLE_RATE = 24_000;

/** A frame of `seconds` of constant PCM at the test rate. */
function frame(
  chunkId: string,
  seconds: number,
  extra: Partial<SpeechAudioFrame> = {}
): SpeechAudioFrame {
  const samples = Math.round(seconds * SAMPLE_RATE);
  const pcm = new Uint8Array(samples * 2);
  if (samples > 0) new DataView(pcm.buffer).setInt16(0, 1000, true);
  return {
    kind: "audio",
    seq: 0,
    chunkId,
    sampleRate: SAMPLE_RATE,
    textStart: 0,
    textEnd: 5,
    messageId: undefined,
    endOfChunk: false,
    pcm,
    rate: 1,
    ...extra
  };
}

const closing = (chunkId: string): SpeechAudioFrame =>
  frame(chunkId, 0, { endOfChunk: true, pcm: new Uint8Array(0) });

let context: FakeAudioContext;
let played: string[];
let playing: boolean[];
let player: SpeechPlayer;

beforeEach(() => {
  context = new FakeAudioContext();
  setAudioContextFactoryForTests(() => context as unknown as AudioContext);
  played = [];
  playing = [];
  player = new SpeechPlayer({
    onChunkPlayed: (id) => played.push(id),
    onPlayingChange: (value) => playing.push(value)
  });
});

afterEach(() => {
  setAudioContextFactoryForTests(undefined);
});

describe("SpeechPlayer scheduling", () => {
  it("waits for a pre-roll, then plays the burst gapless", () => {
    player.enqueue(frame("1.0.0", 0.05));
    expect(context.sources).toHaveLength(0);
    expect(player.isPlaying()).toBe(true);
    player.enqueue(frame("1.0.0", 0.05));
    player.enqueue(frame("1.0.0", 0.06));
    expect(context.sources).toHaveLength(3);
    const [first, second, third] = context.sources;
    expect(second!.startedAt).toBeCloseTo(first!.endsAt, 9);
    expect(third!.startedAt).toBeCloseTo(second!.endsAt, 9);
    // Later frames of a sounding burst go right behind it, with no pre-roll.
    player.enqueue(frame("1.0.0", 0.05));
    expect(context.sources[3]!.startedAt).toBeCloseTo(third!.endsAt, 9);
  });

  it("starts a short chunk at once when its closing frame arrives", () => {
    player.enqueue(frame("1.0.0", 0.05));
    player.enqueue(closing("1.0.0"));
    expect(context.sources).toHaveLength(1);
  });

  it("starts what waits for its pre-roll when the stream ends", () => {
    player.enqueue(frame("r.0", 0.05));
    player.flush();
    expect(context.sources).toHaveLength(1);
  });
});

describe("SpeechPlayer chunk reports", () => {
  it("reports a chunk only after its last buffer finished on the audio clock", () => {
    player.enqueue(frame("1.0.0", 0.2));
    player.enqueue(closing("1.0.0"));
    expect(played).toEqual([]);
    context.advance(0.1);
    expect(played).toEqual([]);
    context.advance(0.2);
    expect(played).toEqual(["1.0.0"]);
    expect(player.isPlaying()).toBe(false);
  });

  it("reports chunks in order and each once", () => {
    player.enqueue(frame("1.0.0", 0.2));
    player.enqueue(closing("1.0.0"));
    player.enqueue(frame("1.0.1", 0.2));
    player.enqueue(closing("1.0.1"));
    context.advance(0.3);
    expect(played).toEqual(["1.0.0"]);
    context.advance(0.3);
    expect(played).toEqual(["1.0.0", "1.0.1"]);
  });

  it("does not report a chunk whose closing frame has not arrived", () => {
    player.enqueue(frame("1.0.0", 0.2));
    context.advance(1);
    expect(played).toEqual([]);
    player.enqueue(closing("1.0.0"));
    expect(played).toEqual(["1.0.0"]);
  });
});

describe("SpeechPlayer interrupt", () => {
  it("drops everything queued and sounding and reports none of it", () => {
    player.enqueue(frame("1.0.0", 0.3));
    player.enqueue(closing("1.0.0"));
    player.enqueue(frame("1.0.1", 0.05));
    player.stop();
    expect(context.sources.map((source) => source.stopped)).toEqual([true, true]);
    expect(player.isPlaying()).toBe(false);
    context.advance(2);
    expect(played).toEqual([]);
    // The next answer starts a fresh burst.
    player.enqueue(frame("2.0.0", 0.3));
    expect(context.sources).toHaveLength(3);
    expect(context.sources[2]!.startedAt).toBeGreaterThanOrEqual(context.currentTime);
  });

  it("tells the listeners when playing starts and stops", () => {
    player.enqueue(frame("1.0.0", 0.2));
    player.enqueue(closing("1.0.0"));
    context.advance(1);
    expect(playing).toEqual([true, false]);
  });

  it("resolves waitUntilSilent once the queue played out", async () => {
    player.enqueue(frame("1.0.0", 0.2));
    player.enqueue(closing("1.0.0"));
    const silent = vi.fn();
    void player.waitUntilSilent().then(silent);
    context.advance(0.1);
    await Promise.resolve();
    expect(silent).not.toHaveBeenCalled();
    context.advance(1);
    await Promise.resolve();
    expect(silent).toHaveBeenCalled();
  });
});

describe("SpeechPlayer pace", () => {
  it("plays a faster pace shorter without changing the sample rate (pitch)", () => {
    const seconds = 1;
    const samples = SAMPLE_RATE * seconds;
    const pcm = new Uint8Array(samples * 2);
    const view = new DataView(pcm.buffer);
    for (let i = 0; i < samples; i++) {
      view.setInt16(
        i * 2,
        Math.round(8000 * Math.sin((2 * Math.PI * 200 * i) / SAMPLE_RATE)),
        true
      );
    }
    player.enqueue(frame("1.0.0", 0, { pcm, rate: 1.5 }));
    player.enqueue(frame("1.0.0", 0, { endOfChunk: true, pcm: new Uint8Array(0), rate: 1.5 }));
    const duration = context.sources.reduce(
      (sum, source) => sum + (source.buffer?.duration ?? 0),
      0
    );
    expect(duration).toBeGreaterThan(seconds / 1.5 - 0.08);
    expect(duration).toBeLessThan(seconds / 1.5 + 0.08);
    for (const source of context.sources) expect(source.buffer?.sampleRate).toBe(SAMPLE_RATE);
  });
});

describe("SpeechPlayer level", () => {
  it("is 0 while silent and follows the analyser while playing", () => {
    expect(player.level()).toBe(0);
    player.enqueue(frame("1.0.0", 0.3));
    player.enqueue(closing("1.0.0"));
    context.analyserValue = 0.2;
    const loud = player.level();
    expect(loud).toBeGreaterThan(0.2);
    expect(loud).toBeLessThanOrEqual(1);
  });
});
