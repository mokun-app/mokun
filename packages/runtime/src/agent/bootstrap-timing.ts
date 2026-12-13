/**
 * Per-submit bootstrap phase timings for trace + parity scoreboard.
 */

export interface BootstrapPhaseTiming {
  phase: string;
  ms: number;
}

export interface SubmitBootstrapTelemetry {
  totalMs: number;
  phases: BootstrapPhaseTiming[];
  cacheHits: string[];
}

export class BootstrapTimer {
  private readonly phases = new Map<string, number>();
  private readonly cacheHits: string[] = [];
  private readonly startedAt = performance.now();

  recordCacheHit(label: string): void {
    if (!this.cacheHits.includes(label)) {
      this.cacheHits.push(label);
    }
  }

  async measure<T>(phase: string, fn: () => Promise<T>): Promise<T> {
    const start = performance.now();
    try {
      return await fn();
    } finally {
      this.phases.set(phase, Math.round(performance.now() - start));
    }
  }

  /** Sync section timer — call the returned function when the section ends. */
  startPhase(phase: string): () => void {
    const start = performance.now();
    return () => {
      this.phases.set(phase, Math.round(performance.now() - start));
    };
  }

  finish(): SubmitBootstrapTelemetry {
    const phases = [...this.phases.entries()]
      .map(([phase, ms]) => ({ phase, ms }))
      .sort((a, b) => b.ms - a.ms || a.phase.localeCompare(b.phase));
    return {
      totalMs: Math.round(performance.now() - this.startedAt),
      phases,
      cacheHits: [...this.cacheHits]
    };
  }
}
