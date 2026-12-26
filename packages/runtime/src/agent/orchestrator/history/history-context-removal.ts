/**
 * Context-removal notification for HistoryManager.
 * Split out of `history-manager.ts`.
 */
import type {
  CompactionProvenance,
  ContextRemovalKind
} from "../../turn/history/history-manager-types.js";

export interface ContextRemovalNotifierState {
  lastCompactionProvenance: CompactionProvenance | null;
}

export function notifyHistoryContextRemoved(
  state: ContextRemovalNotifierState,
  kind: ContextRemovalKind,
  reason: string,
  onContextRemoved?: (event: { readonly kind: ContextRemovalKind; readonly reason: string }) => void
): void {
  if (kind === "compaction") {
    const provenance = state.lastCompactionProvenance;
    if (provenance) {
      const mode = provenance.decisions.some((decision) => typeof decision === "object")
        ? "summarized"
        : "deterministic";
      console.error(
        `[context-bridge] fingerprint=${provenance.bridgeFingerprint} replaced=${Math.max(
          0,
          provenance.replacedRange[1] - provenance.replacedRange[0]
        )} mode=${mode}`
      );
    }
  }
  onContextRemoved?.({ kind, reason });
}
