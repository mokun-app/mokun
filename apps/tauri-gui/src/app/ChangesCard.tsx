/** The changes companion: the review of the open chat's turn as a paper shell card. */

import { useEffect, useMemo, type JSX } from "react";
import type { ChatStore } from "../application/chat-store.js";
import {
  followLatestChanges,
  reviewChanges,
  useChatReview,
  useWaitingComments
} from "../application/changes-review.js";
import { latestChanges } from "../application/latest-changes.js";
import { ChangesReviewPanel } from "../features/chat/ChangesReviewPanel.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../features/shell/MainShell.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

interface ChangesCardProps {
  mode: ThemeMode;
  chat: string | null;
  workspaceRoot: ReturnType<ChatStore["getSnapshot"]>["stream"]["workspaceRoot"];
  commands: AppCommands;
  /** The chat's transcript; empty while another chat's is on screen. */
  messages: readonly unknown[];
  openEditorFile: (relativePath: string) => void;
  onClose: () => void;
}

export function ChangesCard(props: ChangesCardProps): JSX.Element | null {
  const { mode, chat, commands } = props;
  const review = useChatReview(chat);
  const latest = useMemo(() => latestChanges(props.messages), [props.messages]);
  // Also when the last waiting comment has gone: that is when a held review may move on.
  const waiting = useWaitingComments(chat);
  useEffect(() => {
    if (latest) followLatestChanges(chat, latest);
  }, [chat, latest, review, waiting]);
  const earlier = latest && review && review.answerId !== latest.answerId ? latest : null;
  if (!review) return null;
  return (
    <div
      style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", padding: BACK_CARD_PADDING }}
    >
      <div style={shellCardStyle(mode, "paper")}>
        <ChangesReviewPanel
          key={review.id}
          mode={mode}
          chat={chat}
          review={review}
          onShowLatest={earlier ? () => reviewChanges(chat, earlier) : undefined}
          actions={{
            revertFile: commands.revertCheckpointFile,
            undoneFiles: commands.undoneCheckpointFiles,
            openInEditor: props.openEditorFile,
            workspaceRoot: props.workspaceRoot ?? null,
            fetchMessageDetails: commands.fetchMessageDetailsBody
          }}
          onClose={props.onClose}
        />
      </div>
    </div>
  );
}
