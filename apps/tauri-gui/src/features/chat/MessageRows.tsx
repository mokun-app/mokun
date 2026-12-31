/**
 * User/assistant/system/tool message rows. One malformed row renders nothing —
 * it never blanks the timeline. Control-audience rows are harness-only and
 * never render. Tool rows render their canonical presentation (title/summary),
 * never a re-derived label. Per-row actions (copy/regenerate/edit/rewind/fork/
 * retry) are gated by the pure `message-actions.ts` rules; the row views only
 * render what that module allows. Visual parity lives in the per-role
 * modules: `UserMessageRow.tsx` (Swift `UserRow`) and `AssistantMessageRow.tsx`
 * (Swift `AssistantMessageRow`); shared footer chrome in `message-row-chrome.tsx`.
 * Sub-agent lifecycle notices fold into one card per run
 * (`domain/sub-agents.ts` → `SubAgentAccordionRow.tsx`, Swift `groupMessages`).
 * Outline tool rows render as a chapter divider / side-task chip (`OutlineRows.tsx`);
 * `suggest_followups` / `show_places` rows as follow-up chips / a place card.
 */

import type { JSX } from "react";
import { Fragment, memo, useMemo, useRef, useState } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import { Icon } from "../../ui/icons/Icon.js";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { ToolResultPreview } from "./ToolResultPreview.js";
import { AssistantRow } from "./AssistantMessageRow.js";
import { agentStartedTarget } from "../../domain/agent-run-chat.js";
import { AgentStartedRow } from "./AgentStartedCard.js";
import { RunTriggerRow } from "./RunTriggerRow.js";
import { SessionMessageCard } from "./SessionMessageCard.js";
import { PullRequestNewsRow } from "./PullRequestNewsRow.js";
import { UserRow } from "./UserMessageRow.js";
import { UndoRestoreButton } from "./UndoRestoreButton.js";
import { DeferredNote, RowActions, type MessageActionHandlers } from "./message-row-chrome.js";
import { groupSubAgentMessages, findSubAgent, type SubAgentView } from "../../domain/sub-agents.js";
import { isRunAnchoredInRail } from "../../domain/sub-agent-runs.js";
import { SubAgentAccordionRow } from "./SubAgentAccordionRow.js";
import { getChatAppearancePrefs } from "./chat-appearance-prefs.js";
import { CardRow, isCardMessage } from "./CardRows.js";
import { ChapterDivider } from "./OutlineRows.js";
import { CompactionDivider } from "./CompactionDivider.js";
import { TalkSessionDivider } from "./TalkSessionDivider.js";
import { talkDividerMinutes } from "../../domain/talk-session-divider.js";
import { Button } from "../../ui/primitives/Button.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  systemFailureNotice,
  systemFailureRemedy,
  type ProviderRemedy
} from "../../domain/failure-notice.js";
import { FailureGlyph } from "./FailureGlyph.js";
import { buildRowScopes, type RowScope } from "./row-scope.js";
import { readVisibleMessages } from "./timeline-rows.js";
import { useArrivals } from "../../ui/primitives/use-arrivals.js";

export type { MessageActionHandlers } from "./message-row-chrome.js";
export { MAX_USER_RENDERED_LENGTH } from "./UserMessageRow.js";

function ToolRow({
  mode,
  message,
  scope,
  actions
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const presentation = message.presentation;
  const title =
    presentation?.title ??
    (message.toolName
      ? uiText("chat.messages.ranTool", { tool: message.toolName })
      : uiText("chat.messages.toolResult"));
  const summary = presentation?.summary ?? message.text;
  const failed = message.isError === true || presentation?.phase === "failed";
  const tone = failed ? palette.danger : palette.railInk;
  return (
    <div
      data-role="tool"
      data-tone={message.isError === true ? "error" : "normal"}
      style={{ display: "flex", gap: 8, padding: "4px 0", alignItems: "baseline" }}
    >
      <span style={{ color: tone, flexShrink: 0 }}>
        <Icon id={presentation?.icon ?? "tool"} />
      </span>
      <div style={{ minWidth: 0 }}>
        <span style={{ ...sizeStyle("bodySmall"), color: failed ? palette.ink : palette.railInk }}>
          {title}
        </span>
        {presentation &&
        (presentation.additions !== undefined || presentation.deletions !== undefined) ? (
          <span
            style={{ ...sizeStyle("badge"), marginInlineStart: 6, fontFamily: fontStacks.mono }}
          >
            <span style={{ color: palette.success }}>+{presentation.additions ?? 0}</span>{" "}
            <span style={{ color: palette.danger }}>−{presentation.deletions ?? 0}</span>
          </span>
        ) : null}
        {summary && summary !== title ? (
          <div
            style={{
              ...sizeStyle("caption"),
              color: palette.railInk,
              fontFamily: fontStacks.chrome,
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere"
            }}
          >
            {summary}
          </div>
        ) : null}
        <ToolResultPreview mode={mode} message={message} />
        {message.textDeferred === true ? <DeferredNote mode={mode} /> : null}
        {actions ? (
          <RowActions mode={mode} message={message} scope={scope} actions={actions} />
        ) : null}
      </div>
    </div>
  );
}

function MessageRowView({
  mode,
  message: parsed,
  scope,
  actions,
  readAloudAvailable = false,
  chatFontSize
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions?: MessageActionHandlers | undefined;
  readAloudAvailable?: boolean;
  chatFontSize?: number | undefined;
}): JSX.Element | null {
  if (parsed.role === "user") {
    if (actions?.runTrigger?.messageId === parsed.id) {
      return <RunTriggerRow mode={mode} trigger={actions.runTrigger} />;
    }
    if (parsed.pullRequestNews)
      return <PullRequestNewsRow mode={mode} news={parsed.pullRequestNews} />;
    if (parsed.fromSession) {
      return (
        <SessionMessageCard
          mode={mode}
          message={parsed}
          sender={parsed.fromSession}
          onOpenSession={actions?.openSession}
          {...(chatFontSize !== undefined ? { chatFontSize } : {})}
        />
      );
    }
    return (
      <UserRow
        mode={mode}
        message={parsed}
        scope={scope}
        actions={actions}
        {...(chatFontSize !== undefined ? { chatFontSize } : {})}
      />
    );
  }
  if (parsed.role === "assistant") {
    return (
      <AssistantRow
        mode={mode}
        message={parsed}
        scope={scope}
        actions={actions}
        readAloudAvailable={readAloudAvailable}
        {...(chatFontSize !== undefined ? { chatFontSize } : {})}
      />
    );
  }
  if (parsed.role === "tool" && parsed.presentation?.chapter) {
    return <ChapterDivider mode={mode} chapter={parsed.presentation.chapter} />;
  }
  if (isCardMessage(parsed)) {
    return <CardRow mode={mode} message={parsed} scope={scope} actions={actions} />;
  }
  if (parsed.role === "tool") {
    return <ToolRow mode={mode} message={parsed} scope={scope} actions={actions} />;
  }
  const startedRun = agentStartedTarget(parsed);
  if (startedRun !== null && actions?.openAgentRun) {
    return (
      <AgentStartedRow
        mode={mode}
        text={parsed.text}
        onOpen={() =>
          actions.openAgentRun?.(startedRun.sessionId, startedRun.title) ?? Promise.resolve(null)
        }
      />
    );
  }
  if (parsed.role === "system" && parsed.compaction) {
    return <CompactionDivider mode={mode} title={parsed.text} checkpoint={parsed.compaction} />;
  }
  return <SystemRow mode={mode} message={parsed} scope={scope} actions={actions} />;
}

function SystemRow({
  mode,
  message,
  scope,
  actions
}: {
  mode: ThemeMode;
  message: ChatMessage;
  scope: RowScope;
  actions: MessageActionHandlers | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  const failure = systemFailureNotice(message);
  const remedy = scope.answeredLater ? null : systemFailureRemedy(message);
  return (
    <div
      data-role="system"
      style={{
        padding: "4px 0",
        ...sizeStyle("caption"),
        color: palette.inkMuted,
        textAlign: "center"
      }}
    >
      {failure ? (
        <>
          <span style={{ color: palette.danger }}>
            <FailureGlyph icon={failure.icon} /> {failure.title}
          </span>
          {failure.detail ? ` — ${failure.detail}` : ""}
          {(remedy && actions?.onFailureRemedy) || (!scope.answeredLater && actions?.onContinue) ? (
            <FailureNoticeActions mode={mode} remedy={remedy} actions={actions} />
          ) : null}
        </>
      ) : (
        <>
          {message.text}
          <UndoRestoreButton mode={mode} message={message} actions={actions} />
        </>
      )}
    </div>
  );
}

function FailureNoticeActions({
  mode,
  remedy,
  actions
}: {
  mode: ThemeMode;
  remedy: ProviderRemedy | null;
  actions: MessageActionHandlers;
}): JSX.Element {
  const [continuing, setContinuing] = useState(false);
  const { onFailureRemedy, onContinue } = actions;
  return (
    <div style={{ marginTop: 8, display: "flex", gap: 8, justifyContent: "center" }}>
      {remedy && onFailureRemedy ? (
        <Button
          mode={mode}
          variant="primary"
          size="compact"
          onClick={() => onFailureRemedy(remedy)}
        >
          {uiText(remedy === "pick_model" ? "chat.remedyPickModel" : "chat.remedyOpenProviders")}
        </Button>
      ) : null}
      {onContinue ? (
        <Button
          mode={mode}
          variant="secondary"
          size="compact"
          disabled={continuing}
          onClick={() => {
            setContinuing(true);
            void onContinue().finally(() => setContinuing(false));
          }}
        >
          {uiText(continuing ? "chat.failureContinuing" : "chat.failureContinue")}
        </Button>
      ) : null}
    </div>
  );
}

export interface MessageRowsProps {
  mode: ThemeMode;
  messages: unknown[];
  /** The whole transcript the rows were drawn from (tool rows included); defaults to `messages`. */
  transcript?: ReadonlyArray<unknown>;
  actions?: MessageActionHandlers;
  readAloudAvailable?: boolean;
  chatFontSize?: number;
  /** Decoded `activeSubAgents` — names each accordion's roster entry. */
  activeSubAgents?: SubAgentView[];
}

/** Rows are memoized: a stream frame or an unrelated message change re-renders only the rows it touched. */
export const MessageRow = memo(MessageRowView);

const NO_SUB_AGENTS: SubAgentView[] = [];

function MessageRowsView({
  mode,
  messages,
  transcript,
  actions,
  readAloudAvailable = false,
  chatFontSize,
  activeSubAgents = NO_SUB_AGENTS
}: MessageRowsProps): JSX.Element {
  const parsed = useMemo(() => readVisibleMessages(messages), [messages]);
  const everyMessage = useMemo(
    () => (transcript ? readVisibleMessages(transcript) : parsed),
    [transcript, parsed]
  );
  const items = useMemo(() => groupSubAgentMessages(parsed), [parsed]);
  const talkDividers = useMemo(() => talkDividerMinutes(parsed), [parsed]);
  const arrived = useArrivals(
    items.map((item) => (item.kind === "subAgent" ? item.key : item.message.id))
  );
  const createdFiles = actions?.createdFiles;
  const artifacts = createdFiles?.artifacts;
  const roots = createdFiles?.roots ?? null;
  const previousScopes = useRef<ReadonlyMap<string, RowScope> | undefined>(undefined);
  const scopes = useMemo(() => {
    const next = buildRowScopes(
      parsed,
      artifacts ? { artifacts, roots } : undefined,
      previousScopes.current,
      everyMessage
    );
    previousScopes.current = next;
    return next;
  }, [parsed, everyMessage, artifacts, roots]);
  return (
    <>
      {items.map((item) => {
        if (item.kind === "subAgent") {
          if (isRunAnchoredInRail(item.record)) return null;
          const agent = findSubAgent(item.record.name, activeSubAgents);
          return (
            <div
              key={item.key}
              id={`message-${item.start.id}`}
              className="cx-message-row"
              data-row="subAgent"
            >
              <SubAgentAccordionRow
                mode={mode}
                run={item.record}
                chatFontSize={chatFontSize ?? getChatAppearancePrefs().chatFontSize}
                {...(agent ? { roster: agent } : {})}
              />
            </div>
          );
        }
        const message = item.message;
        const scope = scopes.get(message.id);
        if (!scope) return null;
        // Only the user's own message enters; an answer was already drawn by the live stream.
        const sent = message.role === "user" && !message.pullRequestNews && arrived.has(message.id);
        const talkMinutes = talkDividers.get(message.id);
        return (
          <Fragment key={message.id}>
            {talkMinutes !== undefined ? (
              <TalkSessionDivider mode={mode} minutes={talkMinutes} />
            ) : null}
            <div
              id={`message-${message.id}`}
              className={sent ? "cx-message-row cx-row-in" : "cx-message-row"}
              data-row={message.role}
              {...(sent ? { "data-arrive": "send" } : {})}
            >
              <MessageRow
                mode={mode}
                message={message}
                scope={scope}
                readAloudAvailable={readAloudAvailable}
                {...(chatFontSize !== undefined ? { chatFontSize } : {})}
                {...(actions ? { actions } : {})}
              />
            </div>
          </Fragment>
        );
      })}
    </>
  );
}

export const MessageRows = memo(MessageRowsView);
