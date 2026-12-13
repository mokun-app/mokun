/**
 * A manual-clock stand-in for `AudioContext` (test support): sources record when they were
 * scheduled and end when the clock passes their end, so player tests assert on the audio
 * timeline without a sound card.
 */

export class FakeSource {
  buffer: { duration: number; length: number; sampleRate: number } | null = null;
  onended: (() => void) | null = null;
  startedAt: number | null = null;
  stopped = false;
  connect(): void {}
  disconnect(): void {}
  start(at: number): void {
    this.startedAt = at;
  }
  stop(): void {
    this.stopped = true;
  }
  get endsAt(): number {
    return (this.startedAt ?? 0) + (this.buffer?.duration ?? 0);
  }
}

export class FakeAudioContext {
  currentTime = 0;
  state = "running";
  sampleRate = 48_000;
  destination = {};
  readonly sources: FakeSource[] = [];
  sinkId: string | null = null;
  /** Level the analyser reports, as a constant sample value. */
  analyserValue = 0;

  createGain() {
    return { connect() {}, disconnect() {} };
  }

  createAnalyser() {
    const level = (): number => this.analyserValue;
    return {
      fftSize: 0,
      connect() {},
      disconnect() {},
      getFloatTimeDomainData(target: Float32Array) {
        target.fill(level());
      }
    };
  }

  createBuffer(_channels: number, length: number, sampleRate: number) {
    return {
      length,
      sampleRate,
      duration: length / sampleRate,
      copyToChannel() {}
    };
  }

  createBufferSource(): FakeSource {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }

  resume(): Promise<void> {
    this.state = "running";
    return Promise.resolve();
  }

  setSinkId(id: string): Promise<void> {
    this.sinkId = id;
    return Promise.resolve();
  }

  /** Moves the clock; every started source that ended by then fires `onended`, in order. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    const due = this.sources
      .filter((source) => source.startedAt !== null && !source.stopped && source.onended)
      .filter((source) => source.endsAt <= this.currentTime)
      .sort((a, b) => a.endsAt - b.endsAt);
    for (const source of due) {
      const handler = source.onended;
      source.onended = null;
      handler?.();
    }
  }
}
