/** The changes companion: the open chat's changes column as a paper shell card. */

import { useEffect, useMemo, type JSX } from "react";
import {
  followLatestChanges,
  reviewChanges,
  showChangesScope,
  useChangesScope,
  useChatReview,
  useUncommittedFocus,
  useWaitingComments,
  type ChangesScope
} from "../application/changes-review.js";
import type { WorkspaceChanges } from "../application/inspector-store.js";
import { latestChanges } from "../application/latest-changes.js";
import { ChangesReviewPanel } from "../features/chat/ChangesReviewPanel.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../features/shell/MainShell.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { chatFilesRoot } from "../domain/chat-roots.js";
import type { AppCommands } from "./use-app-commands.js";
import type { InspectorCommands } from "./use-inspector-commands.js";

interface ChangesCardProps {
  mode: ThemeMode;
  chat: string | null;
  stream: Parameters<typeof chatFilesRoot>[0];
  commands: AppCommands;
  /** The chat's transcript; empty while another chat's is on screen. */
  messages: readonly unknown[];
  openEditorFile: (relativePath: string) => void;
  fileChangePreview: InspectorCommands["fileChangePreview"];
  /** A code project's uncommitted files; absent in Chat, which shows only the answer's changes. */
  uncommitted?: WorkspaceChanges | undefined;
  onClose: () => void;
}

export function ChangesCard(props: ChangesCardProps): JSX.Element {
  const { mode, chat, commands } = props;
  const review = useChatReview(chat);
  const scope = useChangesScope(chat);
  const focus = useUncommittedFocus(chat);
  const latest = useMemo(() => latestChanges(props.messages), [props.messages]);
  // Also when the last waiting comment has gone: that is when a held review may move on.
  const waiting = useWaitingComments(chat);
  useEffect(() => {
    if (latest) followLatestChanges(chat, latest);
  }, [chat, latest, review, waiting]);
  const earlier = latest && review && review.answerId !== latest.answerId ? latest : null;
  const show = (next: ChangesScope): void => {
    if (next === "answer" && !review && latest) reviewChanges(chat, latest);
    showChangesScope(chat, next);
  };
  return (
    <div
      style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", padding: BACK_CARD_PADDING }}
    >
      <div style={shellCardStyle(mode, "paper")}>
        <ChangesReviewPanel
          key={chat ?? ""}
          mode={mode}
          chat={chat}
          review={review}
          onShowLatest={earlier ? () => reviewChanges(chat, earlier) : undefined}
          uncommitted={
            props.uncommitted
              ? {
                  scope,
                  onScope: show,
                  changes: props.uncommitted,
                  focus,
                  onOpenFile: props.openEditorFile,
                  history: {
                    port: commands.gitHistory,
                    onAttach: (file) => commands.attachmentActions.attachFiles([file])
                  }
                }
              : undefined
          }
          actions={{
            revertFile: commands.revertCheckpointFile,
            undoneFiles: commands.undoneCheckpointFiles,
            openInEditor: props.openEditorFile,
            workspaceRoot: chatFilesRoot(props.stream) ?? null,
            fetchMessageDetails: commands.fetchMessageDetailsBody,
            runDiff: async (runId, path) => {
              const view = await props.fileChangePreview(path, runId);
              return view.kind === "change" ? view.change.diff : null;
            }
          }}
          onClose={props.onClose}
        />
      </div>
    </div>
  );
}
