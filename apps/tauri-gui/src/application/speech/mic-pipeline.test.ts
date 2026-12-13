import { describe, expect, it } from "vitest";
import { createMicPipeline } from "./mic-pipeline.js";

function tone(seconds: number, rate: number, amplitude = 0.3): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++)
    out[i] = amplitude * Math.sin((2 * Math.PI * 300 * i) / rate);
  return out;
}

describe("createMicPipeline", () => {
  it("uploads 16 kHz s16le batches of about 200 ms", () => {
    const sent: Uint8Array[] = [];
    const pipeline = createMicPipeline(48_000, (pcm) => sent.push(pcm));
    const second = tone(1, 48_000);
    for (let at = 0; at < second.length; at += 2048) pipeline.push(second.subarray(at, at + 2048));
    expect(sent).toHaveLength(5);
    for (const batch of sent) expect(batch.length).toBe(3200 * 2);
  });

  it("drops what it held when the gate closes and sends nothing while closed", () => {
    const sent: Uint8Array[] = [];
    const pipeline = createMicPipeline(16_000, (pcm) => sent.push(pcm));
    pipeline.push(tone(0.15, 16_000));
    pipeline.setOpen(false);
    pipeline.push(tone(1, 16_000));
    expect(sent).toHaveLength(0);
    pipeline.setOpen(true);
    // The 150 ms held before the close are gone: 100 ms more is not yet a batch.
    pipeline.push(tone(0.1, 16_000));
    expect(sent).toHaveLength(0);
    pipeline.push(tone(0.1, 16_000));
    expect(sent).toHaveLength(1);
  });

  it("keeps the level alive behind a closed gate", () => {
    const pipeline = createMicPipeline(16_000, () => {});
    pipeline.setOpen(false);
    pipeline.push(tone(0.1, 16_000, 0.4));
    expect(pipeline.level()).toBeGreaterThan(0.2);
  });
});
