/** An answer's changed files, below its footer: only the Code tab has a working tree to review. */

import type { JSX } from "react";
import type { ChangesReview } from "../../application/changes-review.js";
import { readTurnPresentation, type ChatMessage } from "../../domain/presentation.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { useChatSurface } from "./chat-surface.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import type { RowScope } from "./row-scope.js";
import { TurnFilesChangedCard } from "./TurnFilesChangedCard.js";
import type { ChangesReviewActions } from "./use-changes-review.js";

export interface AnswerChangesActions {
  review: (review: Omit<ChangesReview, "id">) => void;
  undoneFiles: ChangesReviewActions["undoneFiles"];
}

export function AssistantFilesChanged({
  mode,
  message,
  scope,
  actions
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
}): JSX.Element | null {
  const surface = useChatSurface();
  const filesChanged = readTurnPresentation(message.turnPresentation)?.filesChanged;
  if (surface !== "code" || !filesChanged || filesChanged.files.length === 0) return null;
  const hydrationSources = scope.hydrationSources;
  return (
    <TurnFilesChangedCard
      mode={mode}
      summary={filesChanged}
      checkpointRunId={scope.runStart?.checkpointRunId || null}
      undoneFiles={actions?.answerChanges?.undoneFiles}
      onReview={(review) => actions?.answerChanges?.review({ ...review, answerId: message.id })}
      {...(hydrationSources && hydrationSources.length > 0 ? { hydrationSources } : {})}
    />
  );
}
