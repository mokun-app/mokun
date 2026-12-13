import type { ContextBudgetTier } from "../context-budget-advisor.js";

/** A one-time note or nudge the run delivers at most once. */
export type RunNote =
  | "shell_file_access"
  | "scratch_area"
  | "shell_edit"
  | "attachment_evidence"
  | "slice_verify";

/** Which one-time notes the run already delivered, plus the context-budget level last nudged. */
export class RunNoteLatches {
  private readonly delivered = new Set<RunNote>();
  private budgetTier: ContextBudgetTier = 0;

  /** Whether the run already delivered this note. */
  has(note: RunNote): boolean {
    return this.delivered.has(note);
  }

  /** Records that the run delivered this note. */
  mark(note: RunNote): void {
    this.delivered.add(note);
  }

  /** Re-arms a note whose condition cleared, so it may fire again. */
  release(note: RunNote): void {
    this.delivered.delete(note);
  }

  /** Highest context-budget nudge level already delivered this run. */
  get contextBudgetTier(): ContextBudgetTier {
    return this.budgetTier;
  }

  /** Records the context-budget nudge level just delivered. */
  setContextBudgetTier(tier: ContextBudgetTier): void {
    this.budgetTier = tier;
  }
}
