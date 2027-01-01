/**
 * Shared message-row chrome: action footers, footer timestamp, read-aloud
 * toggle, deferred-body note. Metrics follow Swift
 * `AssistantMessageRow.assistantActionsFooter` (24pt icon-only controls,
 * `MokunIconSize.chat(fs, -3)` glyphs, spacing 6) and
 * `UserRow.userActionsFooter`, whose labels fold to icons when the row runs out of room.
 * Which actions
 * exist is decided by `message-actions.ts`; this module only orders and paints.
 */

import { useSyncExternalStore, type CSSProperties, type JSX } from "react";
import { CrossFade } from "./CrossFade.js";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import type { AnswerChangesActions } from "./AssistantFilesChanged.js";
import type { ChatMessage, TurnPresentationView } from "../../domain/presentation.js";
import { askToRewind, type RewindPreview } from "./rewind-question.js";
import type { RowScope } from "./row-scope.js";
import { availableActionsFor, type MessageActionKind } from "../../application/message-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  chatSize,
  fontStacks,
  paletteFor,
  typeScale,
  withAlpha,
  type ThemeMode,
  motion,
  radii,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { formatAssistantFooterTimestamp, formatMessageTimestamp } from "./message-timestamp.js";
import { footerGlyphEm, footerLabelSize } from "./markdown-prose-metrics.js";
import { getSpeakingMessageId, subscribeSpeakingMessageId } from "./read-aloud.js";
import { runMessageAction, toggleMessageReadAloud } from "./message-action-run.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import type { FullMessageText } from "./full-message-text.js";
import type { StepDetailActions } from "./step-detail-host.js";

export interface MessageActionHandlers extends Pick<StepDetailActions, "stopCommand"> {
  /** A run is in flight: edit and regenerate are not offered. */
  generating?: boolean;
  /** Runtime `harnessInlineNotice`: a note under the newest answer. */
  harnessInlineNotice?: string | null;
  /** A failure notice's fix: Providers, or the composer's model picker. */
  onFailureRemedy?: (remedy: import("../../domain/failure-notice.js").ProviderRemedy) => void;
  /** Present while the runtime says the generation can resume: Continue beside a failure notice's fix. */
  onContinue?: () => Promise<void>;
  onCopy: (text: string) => void;
  /** An answer's markdown copied with its formatting (HTML beside the plain text). */
  onCopyRich?: (markdown: string) => void;
  onRegenerate: (userMessageId: string, assistantMessageId: string) => void;
  /** Resolves to the refusal reason, null (or nothing) when the runtime took the edit. */
  onEdit: (messageId: string, text: string) => void | Promise<string | null>;
  /** Opens the composer on this message's whole text (the next send resubmits from it). */
  onBeginEdit?: (messageId: string, text: string) => void;
  onRewind: (runId: string) => void;
  /** What a restore would put back, asked before its question; null when the runtime did not say. */
  previewRewind?: (runId: string) => Promise<RewindPreview | null>;
  /** Takes the last restore back, files and conversation. */
  onUndoRewind?: () => Promise<void>;
  onFork: (messageId: string) => void;
  /** A turn's changes: shown beside the chat, and which of them are gone. */
  answerChanges?: AnswerChangesActions;
  /** Answer file links (`file://…#L42`): routed to the editor, Canvas or native opener. */
  openFileLink?: (href: string) => void;
  /** Deferred tool/assistant bodies for Review hunks. */
  fetchMessageDetails?: (messageId: string) => Promise<{
    text?: string | null;
    diff?: string | null;
    fileDiffs?: ReadonlyArray<{ path: string; diff: string }> | null;
    output?: string | null;
    failure?: string | null;
  } | null>;
  /** Deferred turn bodies for Thinking expansion. */
  fetchTurnDetails?: (turnId: string) => Promise<TurnPresentationView | null>;
  /** MCP App views under completed tool steps (`McpAppCard`). */
  mcpApp?: import("./mcp-app-host.js").McpAppHostActions;
  /** Side-task chips: start / dismiss / open the started conversation. */
  sideTask?: import("./OutlineRows.js").SideTaskActions;
  /** Email draft cards: save edits, open the mail client. */
  emailDraft?: import("./use-email-draft.js").EmailDraftActions;
  /** Place cards: open a map URL in the OS. */
  places?: import("./PlacesCard.js").PlacesActions;
  /** Follow-up chips: present only while the chat can take a new message. */
  followUps?: import("./FollowUpChips.js").FollowUpsActions;
  /** An agent run chat: the trigger bubble stands in for the first user message. */
  runTrigger?: import("./RunTriggerRow.js").RunTriggerPort;
  /** The "Started agent" notice's link: opens the run chat; resolves to an error message, null on success. */
  openAgentRun?: (sessionId: string, title: string) => Promise<string | null>;
  /** A session message card's sender link: opens that chat. */
  openSession?: (sessionId: string) => void;
  /** Created-file cards under a turn's final answer (chat surface only). */
  createdFiles?: import("./TurnCreatedFileCards.js").CreatedFilesPort;
  /** Answering inline widgets (follow-up replies, clickable items). */
  inlineWidget?: import("./InlineWidgetReplies.js").InlineWidgetActions;
  /** Answering the plan-approval card on a plan-mode turn. */
  planApproval?: (
    params: import("../../domain/plan-approval.js").PlanApprovalAnswer
  ) => Promise<{ success: boolean; reason?: string }>;
}

const ACTION_LABELS: Record<MessageActionKind, string> = {
  copy: uiText("chat.actions.copy"),
  regenerate: uiAction("message.regenerate").label,
  edit: uiAction("message.edit").label,
  rewind: uiAction("message.restore").label,
  fork: uiAction("message.fork").label
};

const ACTION_GLYPHS: Record<MessageActionKind, string> = {
  copy: uiAction("message.copy").glyph,
  regenerate: uiAction("message.regenerate").glyph,
  edit: uiAction("message.edit").glyph,
  rewind: uiAction("message.restore").glyph,
  fork: uiAction("message.fork").glyph
};

/** The assistant footer copies "the response"; user rows keep the plain verb. */
function actionLabel(kind: MessageActionKind, assistant: boolean): string {
  return kind === "copy" && assistant ? uiAction("message.copy").label : ACTION_LABELS[kind];
}

/** Edit and restore explain themselves in the tooltip; the visible name stays short. */
function actionHelp(kind: MessageActionKind, label: string): string {
  if (kind === "edit") return uiText("chat.actions.editHelp");
  if (kind === "rewind") return uiText("chat.actions.rewindHelp");
  return label;
}

/** Swift footer order: regenerate/fork, then copy (read-aloud follows). */
const ASSISTANT_ORDER: MessageActionKind[] = ["regenerate", "fork", "copy"];

export function DeferredNote({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
      {uiText("chat.actions.deferred")}
    </div>
  );
}

/** Expands a user / assistant body the wire cut short; says so while loading and when the load failed. */
export function ShowFullMessageButton({
  mode,
  body,
  onLoaded,
  chatFontSize = typeScale.chatBase
}: {
  mode: ThemeMode;
  body: Pick<FullMessageText, "load" | "loading" | "failed">;
  onLoaded?: (() => void) | undefined;
  chatFontSize?: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const label = body.loading
    ? uiText("chat.actions.loadingFullMessage")
    : body.failed
      ? uiText("chat.actions.fullMessageFailed")
      : uiText("chat.actions.showFullMessage");
  return (
    <button
      type="button"
      data-role="show-full-message"
      disabled={body.loading}
      onClick={() => {
        void body.load().then((text) => {
          if (text !== null) onLoaded?.();
        });
      }}
      style={{
        fontFamily: fontStacks.chrome,
        fontSize: Math.max(11, Math.min(13, chatFontSize - 3)),
        fontWeight: weights.medium,
        color: body.failed ? palette.danger : palette.accent,
        alignSelf: "flex-start"
      }}
    >
      {label}
    </button>
  );
}

/** Under a user / assistant body the wire cut short: expand it, or say so when it cannot be. */
export function DeferredTextControl({
  mode,
  body,
  onLoaded,
  chatFontSize
}: {
  mode: ThemeMode;
  body: FullMessageText;
  onLoaded?: (() => void) | undefined;
  chatFontSize?: number | undefined;
}): JSX.Element | null {
  if (!body.deferred) return null;
  if (!body.canLoad) return <DeferredNote mode={mode} />;
  return (
    <ShowFullMessageButton
      mode={mode}
      body={body}
      onLoaded={onLoaded}
      {...(chatFontSize !== undefined ? { chatFontSize } : {})}
    />
  );
}

export function FooterTimestamp({
  mode,
  message,
  scope,
  assistant = false,
  chatFontSize = typeScale.chatBase
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope?: Pick<RowScope, "precedingUser">;
  assistant?: boolean;
  chatFontSize?: number;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  if (!message.createdAt) return null;
  const label =
    assistant && scope
      ? formatAssistantFooterTimestamp(message.createdAt, scope.precedingUser?.createdAt)
      : formatMessageTimestamp(message.createdAt);
  if (!label) return null;
  return (
    <span
      data-role="footer-timestamp"
      style={{
        fontFamily: fontStacks.chrome,
        fontSize: footerLabelSize(chatFontSize),
        fontWeight: weights.medium,
        lineHeight: 1.2,
        color: palette.inkMuted,
        flexShrink: 0,
        paddingInlineStart: assistant ? 4 : 0
      }}
    >
      {label}
    </span>
  );
}

/** SF Symbol footprint + semibold weight for the icon-only footer controls. */
function FooterGlyph({ id, chatFontSize }: { id: string; chatFontSize: number }): JSX.Element {
  return (
    <span style={{ display: "inline-flex", WebkitTextStroke: "0.35px currentColor" }}>
      <PhosphorGlyph id={id} size={footerGlyphEm(chatFontSize)} />
    </span>
  );
}

function iconButtonStyle(mode: ThemeMode, active = false): CSSProperties {
  const palette = paletteFor(mode);
  return {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    // `MokunControlSize.miniIcon`.
    width: 24,
    height: 24,
    borderRadius: radii.segment,
    color: active ? palette.accent : palette.inkMuted,
    background: active ? withAlpha(palette.accent, 0.14) : undefined,
    flexShrink: 0
  };
}

export function ReadAloudButton({
  mode,
  messageId,
  text,
  resolveText,
  chatFontSize = typeScale.chatBase
}: {
  mode: ThemeMode;
  messageId: string;
  text: string;
  /** Loads the whole body when `text` is only the wire preview. */
  resolveText?: (() => Promise<string | null>) | undefined;
  chatFontSize?: number;
}): JSX.Element {
  const speakingId = useSyncExternalStore(
    subscribeSpeakingMessageId,
    getSpeakingMessageId,
    getSpeakingMessageId
  );
  const active = speakingId === messageId;
  return (
    <button
      type="button"
      className="cx-footer-action"
      aria-label={active ? uiText("chat.actions.stopReading") : uiText("chat.actions.readAloud")}
      title={active ? uiText("chat.actions.stopReading") : uiText("chat.actions.readAloud")}
      aria-pressed={active}
      onClick={() => toggleMessageReadAloud(messageId, { text, resolveText }, active)}
      style={iconButtonStyle(mode, active)}
    >
      <FooterGlyph id="speaker-high" chatFontSize={chatFontSize} />
    </button>
  );
}

export function RowActions({
  mode,
  message,
  scope,
  actions,
  iconOnly = false,
  wrap = true,
  exclude = [],
  chatFontSize = typeScale.chatBase
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: Pick<RowScope, "precedingUser">;
  actions: MessageActionHandlers;
  /** Icon-only chrome (assistant footers; a user footer once its labels do not fit); tool rows keep labels. */
  iconOnly?: boolean;
  /** Buttons break onto a second line; off where the caller measures whether the labels fit. */
  wrap?: boolean;
  /** Actions this footer does not paint (Swift user rows copy via menu only). */
  exclude?: readonly MessageActionKind[];
  chatFontSize?: number;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [copied, flashCopied] = useTransientFlag();
  const confirm = useConfirmAlert(mode);
  let kinds = availableActionsFor(message, { generating: actions.generating === true }).filter(
    (kind) => !exclude.includes(kind)
  );
  if (iconOnly && message.role === "assistant") {
    kinds = [...kinds].sort((a, b) => ASSISTANT_ORDER.indexOf(a) - ASSISTANT_ORDER.indexOf(b));
  }
  if (kinds.length === 0) return null;

  const run = (kind: MessageActionKind): void =>
    kind === "rewind"
      ? void askToRewind(message.checkpointRunId ?? "", actions.previewRewind, confirm.ask, () =>
          runMessageAction("rewind", message, scope, actions)
        )
      : runMessageAction(kind, message, scope, actions, { onCopied: () => flashCopied() });

  const labeledStyle: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    height: 24,
    padding: "0 2px",
    borderRadius: radii.segment,
    color: palette.inkMuted,
    flexShrink: 0
  };

  return (
    <div
      data-row-actions
      data-icon-only={iconOnly ? "true" : undefined}
      style={{
        display: "flex",
        gap: iconOnly ? 6 : 8,
        flexWrap: wrap ? "wrap" : "nowrap",
        alignItems: "center"
      }}
    >
      {kinds.map((kind) => {
        const done = kind === "copy" && copied;
        const label = actionLabel(kind, message.role === "assistant");
        return (
          <button
            key={kind}
            type="button"
            className="cx-footer-action"
            aria-label={label}
            title={done ? uiText("chat.common.copiedBang") : actionHelp(kind, label)}
            onClick={() => run(kind)}
            style={
              iconOnly
                ? { ...iconButtonStyle(mode), ...(done ? { color: palette.success } : {}) }
                : labeledStyle
            }
          >
            <span
              style={{
                display: "inline-flex",
                position: "relative",
                transform: done ? "scale(1.18)" : "none",
                transition: `transform ${motion.pop}`
              }}
            >
              <CrossFade id={done ? "check" : kind}>
                {iconOnly ? (
                  <FooterGlyph
                    id={done ? "check" : ACTION_GLYPHS[kind]}
                    chatFontSize={chatFontSize}
                  />
                ) : (
                  <PhosphorGlyph
                    id={done ? "check" : ACTION_GLYPHS[kind]}
                    size={chatSize(chatFontSize, -4, 12, 15)}
                  />
                )}
              </CrossFade>
            </span>
            {iconOnly ? null : (
              <span
                style={{
                  fontFamily: fontStacks.chrome,
                  fontSize: footerLabelSize(chatFontSize),
                  fontWeight: weights.medium
                }}
              >
                {kind === "fork" && message.role === "user"
                  ? uiText("chat.actions.forkShort")
                  : label}
              </span>
            )}
          </button>
        );
      })}
      {confirm.element}
    </div>
  );
}
