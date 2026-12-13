/**
 * AudioWorklet side of the microphone capture: hands the main thread the raw mono blocks of
 * the first input channel, a few quanta at a time. It is bundled as its own file
 * (`mic-worklet-url.ts`) because the CSP allows scripts from 'self' only; resampling and
 * batching stay on the main thread (`mic-pipeline.ts`), where they are tested.
 */

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(
  name: string,
  processor: new () => AudioWorkletProcessor & {
    process(inputs: Float32Array[][]): boolean;
  }
): void;

/**
 * Samples collected before one message (about 43 ms at 48 kHz): 375 messages a second are too many.
 * @provenance design
 */
const POST_EVERY_SAMPLES = 2048;

class MicCaptureProcessor extends AudioWorkletProcessor {
  private held = new Float32Array(POST_EVERY_SAMPLES);
  private filled = 0;

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    let offset = 0;
    while (offset < channel.length) {
      const take = Math.min(channel.length - offset, this.held.length - this.filled);
      this.held.set(channel.subarray(offset, offset + take), this.filled);
      this.filled += take;
      offset += take;
      if (this.filled === this.held.length) {
        const block = this.held;
        this.port.postMessage(block, [block.buffer]);
        this.held = new Float32Array(POST_EVERY_SAMPLES);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor("mokun-mic-capture", MicCaptureProcessor);
