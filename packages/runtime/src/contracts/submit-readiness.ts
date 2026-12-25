export interface SubmitReadinessGate {
  /** Short id for logs (`mcp`, `workspace-boundary`). */
  readonly name: string;
  /** Idempotent: settles at once when already ready. */
  wait(): Promise<void>;
  /** Own wait in place of the submit's budget: a gate that waits for a person, not a process. */
  readonly budgetMs?: number;
}
