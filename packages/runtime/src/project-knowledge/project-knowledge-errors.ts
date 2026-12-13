/** Failures of the thread that holds the knowledge index, as callers see them. */

/** The worker died while this request was in flight; the index restarts itself. */
export class KnowledgeWorkerCrashedError extends Error {
  constructor(
    message: string,
    /** When the next request may start a replacement worker. */
    readonly restartInMs: number,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = "KnowledgeWorkerCrashedError";
  }
}

export class KnowledgeIndexClosedError extends Error {
  constructor() {
    super("The project knowledge index is closed");
    this.name = "KnowledgeIndexClosedError";
  }
}

/** The worker cannot be started, or keeps crashing: the index stays off until the process restarts. */
export class KnowledgeIndexUnavailableError extends Error {
  constructor(reason: string) {
    super(`The project knowledge index is not available: ${reason}`);
    this.name = "KnowledgeIndexUnavailableError";
  }
}
