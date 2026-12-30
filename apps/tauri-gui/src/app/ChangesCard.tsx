/** The changes companion: the review of the open chat's turn as a paper shell card. */

import type { JSX } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { useChatReview } from "../application/changes-review.js";
import { ChangesReviewPanel } from "../features/chat/ChangesReviewPanel.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../features/shell/MainShell.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

interface ChangesCardProps {
  mode: ThemeMode;
  chat: string | null;
  workspaceRoot: ReturnType<ChatStore["getSnapshot"]>["stream"]["workspaceRoot"];
  commands: AppCommands;
  openEditorFile: (relativePath: string) => void;
  onClose: () => void;
}

export function ChangesCard(props: ChangesCardProps): JSX.Element | null {
  const { mode, chat, commands } = props;
  const review = useChatReview(chat);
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
