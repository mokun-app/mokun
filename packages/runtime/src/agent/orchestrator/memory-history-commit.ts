/**
 * Commit per-submit memory injection into append-only history.
 *
 * Consumes a snapshot prepared by `MemoryContextInjector.prepareSubmit`.
 * Does not retrieve again — a missing snapshot fails closed to no injection.
 */
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";

export function commitPreparedMemoryInjectionToHistory(args: {
  memoryInjector: MemoryContextInjector | undefined;
  /** `latestOnly`: a state delta, written unless it is the newest notice already. */
  addSystemNoticeOnce: (content: string, options?: { latestOnly?: boolean }) => boolean;
  /** Whether history holds this notice: decides between the whole topic index and its delta. */
  hasSystemNotice: (content: string) => boolean;
  /** Live prompt budget the snapshot's token budget scales with. */
  promptBudgetTokens?: number | undefined;
}): boolean {
  const { memoryInjector, addSystemNoticeOnce } = args;
  if (!memoryInjector?.hasPreparedSnapshot()) return false;
  const injection = memoryInjector.buildInjectionMessage(args.promptBudgetTokens);
  if (!injection.success) return false;
  // The index changes only when the store does, so it is written ahead of the
  // per-request snapshot.
  const index = memoryInjector.indexNotice(args.hasSystemNotice);
  const wroteIndex = index
    ? addSystemNoticeOnce(index.text, index.delta ? { latestOnly: true } : undefined)
    : false;
  if (!injection.systemMessage?.trim()) return wroteIndex;
  return addSystemNoticeOnce(injection.systemMessage) || wroteIndex;
}
