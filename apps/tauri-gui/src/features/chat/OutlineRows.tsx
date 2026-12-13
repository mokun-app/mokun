/**
 * Transcript rows the conversation outline adds (runtime
 * `agent/presentation/conversation-outline.ts`): a `mark_chapter` tool row is
 * drawn as a chapter divider, a `suggest_side_task` row as a side-task chip
 * that offers to start the task in a new conversation. Both replace the tool
 * step — the rail never shows them (`timeline-outline.ts`).
 */

import { useState, type JSX } from "react";
import type { ChapterView, SideTaskView } from "../../domain/conversation-outline.js";
import { Button } from "../../ui/primitives/Button.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { WorkbenchReply } from "./GitStrip.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface SideTaskActions {
  start: (messageId: string) => Promise<WorkbenchReply>;
  dismiss: (messageId: string) => Promise<WorkbenchReply>;
  /** Focus another conversation (the started task). */
  open: (sessionId: string) => void;
}

export function ChapterDivider({
  mode,
  chapter
}: {
  mode: ThemeMode;
  chapter: ChapterView;
}): JSX.Element {
  const palette = paletteFor(mode);
  const line = { flex: 1, height: 1, background: withAlpha(palette.borderSoft, 0.9) };
  return (
    <div
      role="separator"
      aria-label={uiText("chat.outline.chapter", { title: chapter.title })}
      data-chapter=""
      title={chapter.summary}
      style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 0 10px" }}
    >
      <span aria-hidden="true" style={line} />
      <span
        style={{
          maxWidth: "70%",
          ...sizeStyle("caption", "semibold"),
          color: palette.inkSecondary,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {chapter.title}
      </span>
      <span aria-hidden="true" style={line} />
    </div>
  );
}

export interface SideTaskCardProps {
  mode: ThemeMode;
  messageId: string;
  sideTask: SideTaskView;
  actions?: SideTaskActions | undefined;
}

export function SideTaskCard({
  mode,
  messageId,
  sideTask,
  actions
}: SideTaskCardProps): JSX.Element {
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startedId, setStartedId] = useState<string | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);

  if (sideTask.status === "dismissed") {
    return (
      <div
        data-side-task="dismissed"
        style={{ padding: "4px 0", ...sizeStyle("caption"), color: palette.inkMuted }}
      >
        {uiText("chat.outline.sideTaskDismissed", { title: sideTask.title })}
      </div>
    );
  }

  const sessionId = sideTask.sessionId ?? startedId;
  const started = sideTask.status === "started" || startedId !== null;
  const act = (
    run: (id: string) => Promise<WorkbenchReply>,
    onOk?: (reply: WorkbenchReply) => void
  ): void => {
    setBusy(true);
    setError(null);
    void run(messageId)
      .then((reply) => {
        if (reply.ok) onOk?.(reply);
        else setError(reply.reason);
      })
      .catch(() => setError(uiText("chat.outline.requestFailed")))
      .finally(() => setBusy(false));
  };

  return (
    <div
      data-side-task={started ? "started" : "offered"}
      style={{
        margin: "8px 0",
        padding: 12,
        display: "flex",
        gap: 10,
        alignItems: "flex-start",
        borderRadius: radii.panel,
        background: withAlpha(palette.panelBackground, 0.92),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`
      }}
    >
      <IconTile mode={mode} glyph="lightbulb" size={tileSizes.md} />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
          {sideTask.title}
        </span>
        {sideTask.summary ? (
          <span
            style={{
              ...sizeStyle("bodySmall"),
              color: palette.inkSecondary,
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
              overflow: "hidden"
            }}
          >
            {sideTask.summary}
          </span>
        ) : null}
        {sideTask.prompt ? (
          <button
            type="button"
            aria-expanded={promptOpen}
            onClick={() => setPromptOpen((open) => !open)}
            style={{
              alignSelf: "flex-start",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: 0,
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            <span
              style={{
                display: "inline-flex",
                transform: promptOpen ? "rotate(90deg)" : undefined
              }}
            >
              <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
            </span>
            {uiText("chat.outline.prompt")}
          </button>
        ) : null}
        {promptOpen ? (
          <div
            style={{
              ...sizeStyle("caption"),
              color: palette.inkSecondary,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              maxHeight: 220,
              overflowY: "auto"
            }}
          >
            {sideTask.prompt}
          </div>
        ) : null}
        {error ? <InlineError mode={mode}>{error}</InlineError> : null}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
          {started ? (
            <>
              <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
                {uiText("chat.outline.startedInNewChat")}
              </span>
              {sessionId && actions ? (
                <Button
                  mode={mode}
                  size="compact"
                  variant="secondary"
                  onClick={() => actions.open(sessionId)}
                >
                  {uiText("chat.common.open")}
                </Button>
              ) : null}
            </>
          ) : actions ? (
            <>
              <Button
                mode={mode}
                size="compact"
                variant="primary"
                disabled={busy}
                onClick={() =>
                  act(actions.start, (reply) => {
                    if (reply.ok && reply.sessionId) setStartedId(reply.sessionId);
                  })
                }
              >
                {uiText("chat.outline.startTask")}
              </Button>
              <Button
                mode={mode}
                size="compact"
                variant="secondary"
                disabled={busy}
                onClick={() => act(actions.dismiss)}
              >
                {uiText("chat.outline.dismiss")}
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
