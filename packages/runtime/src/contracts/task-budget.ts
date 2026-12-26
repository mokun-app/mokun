export interface TaskBudgetSnapshot {
  promptTokens: number;
  completionTokens: number;
  /**
   * Prompt + completion. Surfaced because completion alone understates local
   * cost by the prompt:completion ratio (54:1 on a re-prefilling single-slot
   * server), so a completion-only readout hides ~98 % of the work.
   */
  processedTokens: number;
  activeMs: number;
  turns: number;
  warned: boolean;
  halted: boolean;
  /**
   * Leash thresholds. Always 0 so GUI `fractionUsed` stays unset (unlimited).
   * Fields remain for decode compat with older clients.
   */
  warnAt: number;
  haltAt: number;
  activeWarnMs: number;
  activeHaltMs: number;
}
