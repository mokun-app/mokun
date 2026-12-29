/** What the chat says while it waits: the desktop's own lines, by what the run is doing. */

import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import {
  generationStatusLabel,
  resolveGenerationStatus,
  type GenerationStatusKind
} from "../../../tauri-gui/src/domain/generation-status.js";
import { readSubmitTopic } from "../../../tauri-gui/src/domain/submit-topic.js";

/** Said elsewhere: by the ask in the prompt's place, the footer or the turn that failed. */
const ELSEWHERE: ReadonlySet<GenerationStatusKind["kind"]> = new Set([
  "awaitingPermission",
  "awaitingInput",
  "failed",
  "stopped"
]);

/** Null while the chat shows for itself what happens (`shown`), or nothing runs. */
export function waitingWords(
  stream: ChatStoreView["stream"],
  shown: boolean,
  now: number
): string | null {
  const { scalars, localEngine, streamingText } = stream;
  const status = resolveGenerationStatus({
    generating: scalars.generating === true,
    generationPhase: (scalars.generationPhase ?? null) as ShownGenerationPhase | null,
    loadingText: localEngine?.loadingText,
    promptProgress: typeof scalars.promptProgress === "number" ? scalars.promptProgress : null,
    streamingText,
    railLine: shown
  });
  if (ELSEWHERE.has(status.kind)) return null;
  return generationStatusLabel(status, now, "code", readSubmitTopic(scalars.submitTopic));
}
