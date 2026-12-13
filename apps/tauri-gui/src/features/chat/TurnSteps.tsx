/**
 * Structured thinking/tool turn chrome. Renders canonical runtime scalars —
 * step kind/phase/title/summary/icon, collapse summary, files-changed card —
 * and never re-derives labels from display strings. The rail is the one
 * ordering owner of a user turn (Swift `TurnSegmentedTimeline`): consecutive
 * thinking/tool steps form a collapsible group, each `answer` step is plain
 * prose between groups; one tool stays a plain row, two or more fold under a
 * header. A live rail announces through a polite status region and, like a
 * finished one, stays shut until the user opens it; its tools in flight are painted by
 * `TurnLivePulse` below the streaming answer instead of as a rail row.
 * Visual rhythm matches Swift `TurnCursorStepLine` / `ChatGutter` (muted sans
 * verbs, no phase-status noise on completed tools).
 */

import type { JSX } from "react";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  readTurnPresentation,
  type ChatStepView,
  type TurnPresentationView
} from "../../domain/presentation.js";
import { useTurnHydration } from "./use-turn-hydration.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { TurnStepRow } from "./TurnStepRow.js";
import { HydrationNotes, TurnRailRows } from "./TurnRailRows.js";
import { BrowserStepCard } from "./BrowserStepCard.js";
import { isBrowserCardStep } from "./rail-rows.js";
import { TurnStepGroup } from "./TurnStepGroup.js";
import { chatGutter, turnActivityMetrics } from "./chat-gutter.js";
import { opensByItself } from "./turn-group-expansion.js";
import { aggregateDiffStats, exploreCollapseIcon, groupHeader } from "./turn-group-header.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import type { RailRowView } from "./rail-row-view.js";
import {
  answerStepText,
  deriveTurnRail,
  segmentHasHeader,
  stepsBesideRow
} from "./turn-timeline-segments.js";
import { uiText } from "../../i18n/ui-text.js";
import { motionDuration } from "../../ui/theme/tokens.js";
import { useNow } from "./SubAgentStatusGlyph.js";

const LIVE_REASONING_RENDER_CHARS = 6_000;

export interface TurnStepsProps {
  mode: ThemeMode;
  turn: unknown;
  live: boolean;
  /** Full deferred turn body, fetched only when the collapsed turn is expanded. */
  fetchTurnDetails?: (turnId: string) => Promise<TurnPresentationView | null>;
  /** Append stream for the active thinking step. Full state stays in the store. */
  streamingReasoning?: string | null;
  /** Bounded message reasoning fallback when the step has no body of its own. */
  messageReasoning?: string | null;
  /** The finished row this rail sits on; its own prose is not repeated on the rail. */
  rowMessageId?: string;
}

/** The tail of the live reasoning stream that is drawn, with the notice when it was cut. */
function boundLiveReasoning(streaming: string | null | undefined): {
  text: string | undefined;
  notice: string | undefined;
} {
  if (!streaming) return { text: undefined, notice: undefined };
  const trimmed = streaming.length > LIVE_REASONING_RENDER_CHARS;
  return {
    text: streaming.slice(-LIVE_REASONING_RENDER_CHARS),
    notice: trimmed ? uiText("chat.turn.liveExcerpt") : undefined
  };
}

interface ReasoningContext {
  live: boolean;
  isHydrated: boolean;
  stepIndex: ReadonlyMap<string, number>;
  activeThinkingIndex: number;
  latestThinkingIndex: number;
  boundedLiveReasoning: string | undefined;
  messageReasoning: string | null | undefined;
  thoughtCount: number;
}

function stepReasoning(
  step: ChatStepView,
  collapsible: boolean,
  ctx: ReasoningContext
): string | undefined {
  const index = ctx.stepIndex.get(step.id) ?? -1;
  if (ctx.live && index === ctx.activeThinkingIndex) return ctx.boundedLiveReasoning;
  if (!collapsible) return undefined;
  if (ctx.isHydrated) return step.reasoning;
  // The message's reasoning is the whole call's: it stands in for a lone thought's body only.
  // With several thoughts it repeats the earlier ones under the latest.
  return index === ctx.latestThinkingIndex && ctx.messageReasoning && ctx.thoughtCount === 1
    ? ctx.messageReasoning
    : step.reasoning;
}

function hasRunningThought(steps: readonly ChatStepView[] | undefined): boolean {
  return (
    steps?.some(
      (step) => step.kind === "thinking" && (step.phase === "running" || step.phase === "pending")
    ) ?? false
  );
}

/** The rail drawn for the shown turn; the row's own prose stays on the row. */
function useDerivedRail(
  displayedTurn: TurnPresentationView | null,
  presentation: TurnPresentationView | null,
  live: boolean,
  rowMessageId: string | undefined
): ReturnType<typeof deriveTurnRail> | null {
  return useMemo(
    () =>
      displayedTurn
        ? deriveTurnRail(
            stepsBesideRow(displayedTurn.steps, rowMessageId),
            displayedTurn.groups ?? presentation?.groups ?? [],
            live
          )
        : null,
    [displayedTurn, presentation, live, rowMessageId]
  );
}

function TurnStepsView({
  mode,
  turn,
  live,
  fetchTurnDetails,
  streamingReasoning,
  messageReasoning,
  rowMessageId
}: TurnStepsProps): JSX.Element | null {
  const presentation = readTurnPresentation(turn);
  const {
    hydrated,
    loading: hydrating,
    failed: hydrationFailed,
    request: requestHydration
  } = useTurnHydration(presentation, fetchTurnDetails);
  const { chatFontSize } = useChatAppearancePrefs();
  const isHydrated = hydrated !== null;
  const displayedTurn = hydrated ?? presentation;
  const derived = useDerivedRail(displayedTurn, presentation, live, rowMessageId);
  // The header's thought clock ticks by itself: a second re-render while a thought runs.
  useNow(live && hasRunningThought(displayedTurn?.steps));
  if (!presentation || !displayedTurn || !derived || presentation.steps.length === 0) return null;
  const { stepIndex, latestThinkingIndex, activeThinkingIndex, hasActiveToolStep } = derived;
  const { segments } = derived;
  const { text: boundedLiveReasoning, notice: liveReasoningNotice } =
    boundLiveReasoning(streamingReasoning);
  const showSyntheticThinking =
    live && Boolean(boundedLiveReasoning) && latestThinkingIndex < 0 && !hasActiveToolStep;

  const lastSegment = segments[segments.length - 1];
  if (segments.length === 0 && !showSyntheticThinking) return null;

  const reasoningFor = (step: ChatStepView, collapsible: boolean): string | undefined =>
    stepReasoning(step, collapsible, {
      live,
      isHydrated,
      stepIndex,
      activeThinkingIndex,
      latestThinkingIndex,
      boundedLiveReasoning,
      messageReasoning,
      thoughtCount: displayedTurn.steps.filter((s) => s.kind === "thinking").length
    });

  const attachedThoughts = (view: RailRowView, collapsible: boolean): string =>
    view.thoughtSteps
      .map((thought) => reasoningFor(thought, collapsible))
      .filter(Boolean)
      .join("\n\n");

  const rail = (
    // Swift `TurnSegmentedTimeline`: leading 20 / trailing 10, groupSpacing between segments.
    <div
      style={{
        padding: `0 10px 0 ${chatGutter.rowHorizontal}px`,
        display: "flex",
        flexDirection: "column",
        gap: turnActivityMetrics.groupSpacing
      }}
    >
      {segments.map((segment) => {
        if (segment.kind === "answer") {
          return (
            <TurnAnswerProse
              key={segment.id}
              mode={mode}
              step={segment.step}
              chatFontSize={chatFontSize}
            />
          );
        }
        // The live trailing group is the in-flight work; it folds back once it settles.
        const liveTrailing = live && segment === lastSegment;
        const group = derived.groupRows.get(segment.id);
        if (!group) return null;
        const liveThought = group.projection.liveThoughtId
          ? segment.steps.find((step) => step.id === group.projection.liveThoughtId)
          : undefined;
        const header = groupHeader(segment.group, segment.steps, Date.now());
        return (
          <TurnStepGroup
            key={segment.id}
            groupId={`${presentation.turnId}:${segment.id}`}
            mode={mode}
            header={header}
            icon={exploreCollapseIcon(segment.steps)}
            chatFontSize={chatFontSize}
            onExpand={requestHydration}
            openByDefault={opensByItself(header.chips, liveTrailing)}
            {...(segment.group.todo ? { plan: liveTrailing ? "active" : "done" } : {})}
            live={liveTrailing}
            hasHeader={segmentHasHeader(segment)}
            projection={group.projection}
            diff={aggregateDiffStats(segment.steps)}
            foldedCard={foldedBrowserCard(group.views, mode, chatFontSize)}
          >
            {(from, thoughtClock) => (
              <TurnRailRows
                mode={mode}
                chatFontSize={chatFontSize}
                views={group.views}
                from={from}
                liveThought={liveThought}
                thoughtClock={thoughtClock}
                collapsible={!liveTrailing}
                thoughtsOf={attachedThoughts}
                liveReasoning={boundedLiveReasoning}
                liveReasoningNotice={liveReasoningNotice}
              />
            )}
          </TurnStepGroup>
        );
      })}
      {showSyntheticThinking ? (
        <SyntheticThinkingRow
          mode={mode}
          chatFontSize={chatFontSize}
          turnId={presentation.turnId}
          reasoning={boundedLiveReasoning}
          notice={liveReasoningNotice}
        />
      ) : null}
      <HydrationNotes mode={mode} loading={hydrating} failed={hydrationFailed} />
    </div>
  );

  if (live) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label={uiText("chat.turn.workingLabel")}
        style={{ margin: "8px 0" }}
      >
        {rail}
      </div>
    );
  }

  return (
    // Swift `TurnSegmentedTimeline` inside the `ConversationTurnChrome` VStack
    // (spacing 8 above the answer row).
    <div style={{ margin: "4px 0 8px" }}>{rail}</div>
  );
}

/** The group's last browser card, which a folded settled group keeps under its header. */
function foldedBrowserCard(
  views: readonly RailRowView[],
  mode: ThemeMode,
  chatFontSize: number
): JSX.Element | null {
  const last = views.findLast((view) => view.row.kind === "tool" && isBrowserCardStep(view.head));
  const card = last?.head.browser?.card;
  return last && card ? (
    <BrowserStepCard key={last.key} mode={mode} card={card} chatFontSize={chatFontSize} />
  ) : null;
}

/** The placeholder thinking row of a live turn whose reasoning streams before any thinking step exists. */
function SyntheticThinkingRow({
  mode,
  chatFontSize,
  turnId,
  reasoning,
  notice
}: {
  mode: ThemeMode;
  chatFontSize: number;
  turnId: string;
  reasoning: string | undefined;
  notice: string | undefined;
}): JSX.Element {
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
      <TurnStepRow
        mode={mode}
        chatFontSize={chatFontSize}
        step={{
          id: `${turnId}-live-thinking`,
          kind: "thinking",
          phase: "running",
          title: uiText("chat.thinking.thinkingTitle"),
          summary: "…",
          icon: "memory"
        }}
        {...(reasoning !== undefined ? { reasoning } : {})}
        {...(notice !== undefined ? { reasoningNotice: notice } : {})}
      />
    </ul>
  );
}

/**
 * Mid-turn narration — Swift `TurnPlainAnswerText`: the final answer's prose
 * font, no rail glyph and no icon-column inset.
 */
function TurnAnswerProse({
  mode,
  step,
  chatFontSize
}: {
  mode: ThemeMode;
  step: ChatStepView;
  chatFontSize: number;
}): JSX.Element {
  return (
    <div data-role="turn-answer" style={{ padding: "2px 0" }}>
      <MarkdownRenderer mode={mode} text={answerStepText(step)} fontSize={chatFontSize} />
    </div>
  );
}

/**
 * The live pulse — Swift `resolveTurnChromeLiveStatus` /
 * `TurnLiveActivityStatusRow`: the live rail's tools in flight with the
 * thoughts that ride on each, painted by the timeline below the streaming answer
 * (never stuck above new prose).
 */
function TurnLivePulseView({ mode, turn }: { mode: ThemeMode; turn: unknown }): JSX.Element | null {
  const { chatFontSize } = useChatAppearancePrefs();
  const presentation = readTurnPresentation(turn);
  const steps = presentation?.steps;
  const pulses = useMemo(
    () => (steps ? deriveTurnRail(steps, presentation?.groups ?? [], true).pulses : []),
    [steps, presentation?.groups]
  );
  // A pulse that settles hands over to its rail row: it fades out here while the row fades in there.
  const previous = useRef<RailRowView[]>([]);
  const [leaving, setLeaving] = useState<RailRowView[]>([]);
  useLayoutEffect(() => {
    const keys = new Set(pulses.map((pulse) => pulse.key));
    const gone = previous.current.filter((pulse) => !keys.has(pulse.key));
    previous.current = pulses;
    if (gone.length === 0) return;
    setLeaving((current) => [...current.filter((pulse) => !keys.has(pulse.key)), ...gone]);
    const timer = window.setTimeout(
      () => setLeaving((current) => current.filter((pulse) => !gone.includes(pulse))),
      motionDuration.quick
    );
    return () => window.clearTimeout(timer);
  }, [pulses]);
  const shown = [...pulses, ...leaving.filter((ghost) => !pulses.some((p) => p.key === ghost.key))];
  if (shown.length === 0) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={uiText("chat.turn.currentActivity")}
      data-role="turn-live-pulse"
      style={{ margin: "4px 0 8px", padding: `0 10px 0 ${chatGutter.rowHorizontal}px` }}
    >
      <ul
        style={{
          listStyle: "none",
          margin: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          gap: turnActivityMetrics.rowSpacing
        }}
      >
        {shown.map((pulse) => {
          const thoughtText = pulse.thoughtSteps
            .map((thought) => thought.reasoning)
            .filter(Boolean)
            .join("\n\n");
          const gone = !pulses.includes(pulse);
          return (
            <TurnStepRow
              key={pulse.key}
              mode={mode}
              step={pulse.head}
              chatFontSize={chatFontSize}
              members={pulse.members}
              leaving={gone}
              {...(thoughtText ? { thoughtText } : {})}
            />
          );
        })}
      </ul>
    </div>
  );
}

/** The pulse changes with the live rail only; stream frames leave it alone. */
export const TurnLivePulse = memo(TurnLivePulseView);

/** Re-renders only with its own inputs (rail, reasoning stream, handlers), never with the answer's token frames. */
export const TurnSteps = memo(TurnStepsView);
