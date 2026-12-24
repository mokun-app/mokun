/**
 * The cards a tool row can draw instead of a tool step: side task, e-mail
 * draft, places, follow-up chips. One renderer for both placements — the
 * standalone row (`MessageRows`) and inside the answer's assistant row
 * (`AssistantMessageRow`, from `ChatMessage.attachedCards`).
 */

import type { JSX } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { EmailDraftCard } from "./EmailDraftCard.js";
import { FollowUpChips } from "./FollowUpChips.js";
import type { MessageActionHandlers } from "./message-row-chrome.js";
import { PlacesCard } from "./PlacesCard.js";
import { SideTaskCard } from "./OutlineRows.js";
import type { RowScope } from "./row-scope.js";

/** A tool row whose presentation is one of the cards. */
export function isCardMessage(message: ChatMessage): boolean {
  if (message.role !== "tool") return false;
  const presentation = message.presentation;
  return Boolean(
    presentation?.sideTask ||
    presentation?.emailDraft ||
    presentation?.places ||
    presentation?.followUps
  );
}

export function CardRow({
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
  const presentation = message.presentation;
  if (presentation?.sideTask) {
    return (
      <SideTaskCard
        mode={mode}
        messageId={message.id}
        sideTask={presentation.sideTask}
        actions={actions?.sideTask}
      />
    );
  }
  if (presentation?.emailDraft) {
    return (
      <EmailDraftCard
        // A fork keeps the message ids: its card is another one, not the source chat's.
        key={`${actions?.emailDraft?.sessionId ?? ""}:${message.id}`}
        mode={mode}
        messageId={message.id}
        draft={presentation.emailDraft}
        actions={actions?.emailDraft}
      />
    );
  }
  if (presentation?.places) {
    return (
      <PlacesCard
        mode={mode}
        messageId={message.id}
        places={presentation.places}
        actions={actions?.places}
      />
    );
  }
  if (presentation?.followUps) {
    // Only the newest turn offers chips; a running turn withholds the port.
    if (!actions?.followUps || !scope.isNewestTurn) return null;
    return (
      <FollowUpChips mode={mode} followUps={presentation.followUps} actions={actions.followUps} />
    );
  }
  return null;
}
