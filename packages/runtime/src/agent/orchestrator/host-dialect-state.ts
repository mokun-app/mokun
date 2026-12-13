import type { Dialect } from "../dialect/dialect-types.js";

/** The session's tool-transport latch: the in-band dialect, the structured-output envelope and the instruction notice that announced it. */
export class DialectLatchState {
  private fallbackActive = false;
  private inband: Dialect | undefined;
  private instructionInjected = false;
  private instructionKey = "";
  private cleanSubmits = 0;
  private modelId: string | undefined;

  get structuredToolFallbackActive(): boolean {
    return this.fallbackActive;
  }

  /**
   * Active in-band dialect, or undefined while native tool calling holds.
   * Set only by the escalation ladder in `stream-turn-gates.ts`.
   */
  get inbandDialectActive(): Dialect | undefined {
    return this.inband;
  }

  get structuredToolModeInstructionInjected(): boolean {
    return this.instructionInjected;
  }

  get structuredToolModeInstructionKey(): string {
    return this.instructionKey;
  }

  get dialectLatchCleanSubmits(): number {
    return this.cleanSubmits;
  }

  get dialectModelId(): string | undefined {
    return this.modelId;
  }

  /** Releases the whole latch (model change, or decay after compaction). */
  reset(): void {
    this.fallbackActive = false;
    this.inband = undefined;
    this.instructionInjected = false;
    this.instructionKey = "";
    this.cleanSubmits = 0;
  }

  /** The bridge can drop the history notice; the structured-mode surface adds it back. */
  forgetInstruction(): void {
    this.instructionInjected = false;
    this.instructionKey = "";
  }

  /** A submit that did not use the latch restarts the clean-submit count. */
  resetCleanSubmits(): void {
    this.cleanSubmits = 0;
  }

  /** A latched submit finished without malformed tool JSON. */
  countCleanSubmit(): void {
    this.cleanSubmits += 1;
  }

  /** The escalation ladder moved this session to an in-band dialect. */
  adoptInband(dialect: Dialect): void {
    this.inband = dialect;
  }

  /** The escalation ladder moved this session to the structured envelope, announcing `key`'s tools. */
  adoptStructuredTools(key: string): void {
    this.fallbackActive = true;
    this.instructionInjected = true;
    this.instructionKey = key;
  }

  /** The structured-mode notice now covers the tools named in `key`. */
  commitInstruction(key: string): void {
    this.instructionInjected = true;
    this.instructionKey = key;
  }

  /** The model id the latch was learned for. */
  noteModel(modelId: string): void {
    this.modelId = modelId;
  }
}

/** A host seen through the part of the latch a consumer reads or calls. */
export interface DialectHost<K extends keyof DialectLatchState> {
  readonly dialect: Pick<DialectLatchState, K>;
}
