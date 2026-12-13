/**
 * Commit per-submit memory injection into append-only history.
 *
 * Consumes a snapshot prepared by `MemoryContextInjector.prepareSubmit`.
 * Does not retrieve again — a missing snapshot fails closed to no injection.
 */
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";

export function commitPreparedMemoryInjectionToHistory(args: {
  memoryInjector: MemoryContextInjector | undefined;
  addSystemNoticeOnce: (content: string) => boolean;
  /** Live prompt budget the snapshot's token budget scales with. */
  promptBudgetTokens?: number | undefined;
}): boolean {
  const { memoryInjector, addSystemNoticeOnce } = args;
  if (!memoryInjector?.hasPreparedSnapshot()) return false;
  const injection = memoryInjector.buildInjectionMessage(args.promptBudgetTokens);
  if (!injection.success || !injection.systemMessage?.trim()) return false;
  return addSystemNoticeOnce(injection.systemMessage);
}
