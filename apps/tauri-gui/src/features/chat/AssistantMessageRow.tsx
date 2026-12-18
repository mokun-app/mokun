/**
 * Assistant transcript row — Swift `AssistantMessageRow`: turn chrome above
 * the answer, then a 20pt-gutter VStack (spacing 8) of optional thinking,
 * serif markdown, citations, the answer's cards (`attachedCards`) and the
 * icon-only action footer (regenerate/fork · copy · read-aloud · timestamp).
 */

import type { JSX } from "react";
import { useCallback, useMemo, useState } from "react";
import { readTurnPresentation, type ChatMessage } from "../../domain/presentation.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  typeScale,
  withAlpha,
  type ThemeMode,
  motion,
  radii,
  weights,
  iconSizes
} from "../../ui/theme/tokens.js";
import { CardRow } from "./CardRows.js";
import { Reveal } from "./Reveal.js";
import { Citations } from "./Citations.js";
import { TurnCreatedFileCards } from "./TurnCreatedFileCards.js";
import { markdownWithInlineCitations } from "./inline-citations.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { TurnSteps } from "./TurnSteps.js";
import { InlineWidgetCard } from "./InlineWidget.js";
import { PlanApprovalCard } from "./PlanApprovalCard.js";
import type { RowScope } from "./row-scope.js";
import { TurnFilesChangedCard, type TurnFilesChangedActions } from "./TurnFilesChangedCard.js";
import { useChatSurface } from "./chat-surface.js";
import { chatGutter, thinkingPreviewText } from "./chat-gutter.js";
import { footerIconSize, markdownLayout } from "./markdown-prose-metrics.js";
import {
  DeferredNote,
  FooterTimestamp,
  ReadAloudButton,
  RowActions,
  DeferredTextControl,
  type MessageActionHandlers
} from "./message-row-chrome.js";
import { OpenWorkCard } from "./OpenWorkCard.js";
import { useMessageContextMenu } from "./message-context-menu.js";
import { readAloudSource, useFullMessageText, type FullMessageText } from "./full-message-text.js";
import { HarnessInlineNotice } from "./HarnessInlineNotice.js";
import { uiText } from "../../i18n/ui-text.js";

const NO_CREATED_FILES: RowScope["createdFiles"] = [];
/** Control characters never occur in a URL or title, so they delimit the citation content key. */
const FIELD_SEP = "\u0001";
const RECORD_SEP = "\u0002";

/**
 * Collapsible thinking chrome (Swift `ThinkingRowChrome`): brain + "Thought",
 * preview line, chevron; expanded italic body with leading rail.
 */
function ThinkingBlock({
  mode,
  reasoning,
  chatFontSize
}: {
  mode: ThemeMode;
  reasoning: string;
  chatFontSize: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [expanded, setExpanded] = useState(false);
  const preview = thinkingPreviewText(reasoning);
  const uiSize = proseMatchedSize(chatFontSize);
  // The thought body is an aside: one step under the matched sans size.
  const thoughtSize = proseMatchedSize(chatFontSize - 1);
  return (
    <div data-role="thinking" style={{ padding: "2px 0", maxWidth: "100%" }}>
      <button
        type="button"
        className="cx-thinking-toggle"
        data-expanded={expanded ? "true" : "false"}
        aria-expanded={expanded}
        aria-label={uiText("chat.thinking.toggle")}
        onClick={() => setExpanded((prev) => !prev)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          padding: `${preview ? 4 : 5}px ${chatGutter.headerPaddingH}px`,
          borderRadius: radii.row,
          textAlign: "start",
          fontFamily: fontStacks.chrome,
          background: expanded ? withAlpha(palette.panelBackground, 0.22) : "transparent",
          border: expanded
            ? `0.8px solid ${withAlpha(palette.borderSoft, 0.34)}`
            : "0.8px solid transparent"
        }}
      >
        <span
          style={{
            width: chatGutter.iconColumn,
            height: chatGutter.iconColumn,
            color: palette.railInk,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center"
          }}
          aria-hidden="true"
        >
          <PhosphorGlyph id="brain" size={footerIconSize(chatFontSize)} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span
            style={{
              fontSize: uiSize,
              fontWeight: weights.semibold,
              color: palette.railInk,
              lineHeight: 1.2
            }}
          >
            {uiText("chat.thinking.thought")}
          </span>
          {!expanded && preview ? (
            <span
              dir="auto"
              style={{
                fontSize: uiSize,
                fontWeight: weights.regular,
                lineHeight: 1.2,
                color: palette.railInk,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {preview}
            </span>
          ) : null}
        </span>
        <span
          style={{
            color: palette.railInk,
            flexShrink: 0,
            transform: expanded ? "rotate(90deg)" : "none",
            transition: `transform ${motion.standard}`
          }}
          aria-hidden="true"
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
        </span>
      </button>
      <Reveal open={expanded}>
        <div
          dir="auto"
          style={{
            marginTop: 4,
            marginInlineStart: 8,
            paddingInlineStart: chatGutter.expandedContentLeading - 8,
            paddingInlineEnd: 10,
            paddingTop: 2,
            paddingBottom: 2,
            borderInlineStart: `1px solid ${withAlpha(palette.borderSoft, 0.45)}`,
            fontFamily: fontStacks.chrome,
            fontSize: thoughtSize,
            fontStyle: "italic",
            color: palette.railInk,
            overflowWrap: "anywhere"
          }}
        >
          <MarkdownRenderer mode={mode} text={reasoning} fontSize={thoughtSize} chrome="rail" />
        </div>
      </Reveal>
    </div>
  );
}

/** Icon-only actions, read-aloud (when `body` is given) and the timestamp under the answer. */
function AssistantFooter({
  mode,
  message,
  scope,
  actions,
  body,
  fontSize
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
  body: FullMessageText | null;
  fontSize: number;
}): JSX.Element {
  return (
    <div
      data-role="assistant-footer"
      style={{ display: "flex", alignItems: "center", gap: 6, paddingTop: 2 }}
    >
      {actions ? (
        <RowActions
          mode={mode}
          message={message}
          scope={scope}
          actions={actions}
          iconOnly
          chatFontSize={fontSize}
        />
      ) : null}
      {body ? (
        <ReadAloudButton
          mode={mode}
          messageId={message.id}
          {...readAloudSource(body)}
          chatFontSize={fontSize}
        />
      ) : null}
      <FooterTimestamp
        mode={mode}
        message={message}
        scope={scope}
        assistant
        chatFontSize={fontSize}
      />
    </div>
  );
}

function AssistantTurnChrome({
  mode,
  message,
  actions
}: {
  mode: ThemeMode;
  message: ChatMessage;
  actions: MessageActionHandlers | undefined;
}): JSX.Element | null {
  if (!message.turnPresentation) return null;
  return (
    <TurnSteps
      mode={mode}
      turn={message.turnPresentation}
      live={false}
      rowMessageId={message.id}
      {...(actions?.fetchTurnDetails ? { fetchTurnDetails: actions.fetchTurnDetails } : {})}
      {...(message.reasoning ? { messageReasoning: message.reasoning } : {})}
    />
  );
}

/**
 * Swift `AssistantMessageRow`: the reviewable working tree exists only in the
 * Code tab, below the footer; Chat creates artifacts instead.
 */
function AssistantFilesChanged({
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
      checkpointRunId={scope.precedingUser?.checkpointRunId || null}
      {...(actions?.revertCheckpointFile && actions.openEditorFile
        ? {
            actions: {
              revertFile: actions.revertCheckpointFile,
              openInEditor: actions.openEditorFile,
              workspaceRoot: actions.workspaceRoot ?? null,
              ...(actions.fetchMessageDetails
                ? { fetchMessageDetails: actions.fetchMessageDetails }
                : {})
            } satisfies TurnFilesChangedActions
          }
        : {})}
      {...(hydrationSources && hydrationSources.length > 0 ? { hydrationSources } : {})}
    />
  );
}

export function AssistantRow({
  mode,
  message,
  scope,
  actions,
  readAloudAvailable = false,
  chatFontSize
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
  readAloudAvailable?: boolean;
  chatFontSize?: number | undefined;
}): JSX.Element {
  const body = useFullMessageText(message, actions?.fetchMessageDetails);
  const hasText = body.text.trim().length > 0;
  const hasReasoning = Boolean(message.reasoning && message.reasoning.trim().length > 0);
  /** Reasoning-only mid-turn thoughts — no fork/timestamp chrome (Swift work-activity coalesce). */
  const reasoningOnly = hasReasoning && !hasText;
  const turnHasThinking = Boolean(
    message.turnPresentation?.steps.some((step) => step.kind === "thinking")
  );
  /** When turn chrome already paints thinking, hide the nested Thought accordion (Swift). */
  const showReasoningChrome = hasReasoning && !turnHasThinking;
  const fontSize = chatFontSize ?? typeScale.chatBase;
  const citations = message.citations;
  // Content key (url + title feed the auto-insert matcher): a fresh-but-equal
  // array from the timeline must not recompute the markdown every render.
  const citationKey = (citations ?? [])
    .map((citation) => `${citation.url}${FIELD_SEP}${citation.title ?? ""}`)
    .join(RECORD_SEP);
  // Swift `ChatTimelineBuilder`: markers / bare source URLs → `[n](<url>)`.
  const toMarkdown = useCallback(
    (text: string): string => {
      const sources = (citationKey ? citationKey.split(RECORD_SEP) : []).map((record) => {
        const [url = "", title = ""] = record.split(FIELD_SEP);
        return title ? { url, title } : { url };
      });
      return markdownWithInlineCitations(text.trim(), sources);
    },
    [citationKey]
  );
  const markdownText = useMemo(
    () => (hasText ? toMarkdown(body.text) : ""),
    [hasText, body.text, toMarkdown]
  );
  const showFooter = !reasoningOnly && (Boolean(actions) || readAloudAvailable);
  const createdFilesPort = actions?.createdFiles;
  const widgetPort = actions?.inlineWidget;
  const planApprovalPort = actions?.planApproval;
  const createdFiles = reasoningOnly ? NO_CREATED_FILES : scope.createdFiles;
  const contextMenu = useMessageContextMenu({
    mode,
    message,
    scope,
    actions,
    disabled: reasoningOnly || !hasText,
    hasText,
    answer: {
      resolveMarkdown: async () => {
        const text = await body.load();
        return text === null ? null : toMarkdown(text);
      },
      readAloud: readAloudAvailable ? readAloudSource(body) : null
    }
  });
  return (
    <div data-role="assistant">
      {/* Swift ConversationTurnChrome: collapsed explore rail ABOVE the answer. */}
      <AssistantTurnChrome mode={mode} message={message} actions={actions} />
      <div
        {...contextMenu.rowProps}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: markdownLayout.answerStack,
          padding: `${reasoningOnly ? 2 : 4}px ${chatGutter.rowHorizontal}px ${
            showFooter ? 12 : 4
          }px`
        }}
      >
        {showReasoningChrome ? (
          <ThinkingBlock mode={mode} reasoning={message.reasoning!} chatFontSize={fontSize} />
        ) : null}
        {hasText ? (
          <MarkdownRenderer
            mode={mode}
            text={markdownText}
            fontSize={fontSize}
            {...(citations ? { citations } : {})}
          />
        ) : null}
        {!hasText && message.reasoningDeferred === true ? <DeferredNote mode={mode} /> : null}
        {message.inlineWidget ? (
          <InlineWidgetCard
            mode={mode}
            widget={message.inlineWidget}
            {...(widgetPort ? { onReply: (target) => widgetPort.choose(message.id, target) } : {})}
          />
        ) : null}
        {createdFilesPort && createdFiles.length > 0 ? (
          <TurnCreatedFileCards mode={mode} files={createdFiles} actions={createdFilesPort} />
        ) : null}
        {planApprovalPort && !reasoningOnly && scope.isLatestPlanApproval ? (
          <PlanApprovalCard mode={mode} messageId={message.id} onResolve={planApprovalPort} />
        ) : null}
        {hasText && citations && citations.length > 0 ? (
          <Citations mode={mode} citations={citations} fontSize={fontSize} />
        ) : null}
        {hasText ? <DeferredTextControl mode={mode} body={body} chatFontSize={fontSize} /> : null}
        {message.openWorkCard ? <OpenWorkCard mode={mode} card={message.openWorkCard} /> : null}
        {message.attachedCards?.map((card) => (
          <CardRow key={card.id} mode={mode} message={card} scope={scope} actions={actions} />
        ))}
        {showFooter && hasText && scope.isLatestAssistant && actions?.harnessInlineNotice ? (
          <HarnessInlineNotice
            mode={mode}
            text={actions.harnessInlineNotice}
            chatFontSize={fontSize}
          />
        ) : null}
        {showFooter ? (
          <AssistantFooter
            mode={mode}
            message={message}
            scope={scope}
            actions={actions}
            body={readAloudAvailable && hasText ? body : null}
            fontSize={fontSize}
          />
        ) : !reasoningOnly ? (
          <FooterTimestamp
            mode={mode}
            message={message}
            scope={scope}
            assistant
            chatFontSize={fontSize}
          />
        ) : null}
        <AssistantFilesChanged mode={mode} message={message} scope={scope} actions={actions} />
        {contextMenu.menu}
      </div>
    </div>
  );
}
