/**
 * Structured thinking/tool turn chrome. Renders canonical runtime scalars —
 * step kind/phase/title/summary/icon, collapse summary, files-changed card —
 * and never re-derives labels from display strings. The rail is the one
 * ordering owner of a user turn (Swift `TurnSegmentedTimeline`): consecutive
 * thinking/tool steps form a collapsible group, each `answer` step is plain
 * prose between groups; one tool stays a plain row, two or more fold under a
 * header. Each group is a list of beats (a thought and the chips of the calls it
 * led to, `rail-beats.ts`); a live trailing group is open and announces through a
 * polite status region; every group starts shut at the density default, and a
 * live one says in its header line what is happening now. A tool in flight is a
 * running item in its beat.
 */

import type { JSX } from "react";
import { memo, useMemo } from "react";
import {
  readTurnPresentation,
  type ChatStepView,
  type TurnPresentationView
} from "../../domain/presentation.js";
import { useTurnHydration } from "./use-turn-hydration.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import { HydrationNotes, TurnRailBeats } from "./TurnRailBeats.js";
import { RailBeat, type BeatContext } from "./RailBeat.js";
import { BrowserStepCard } from "./BrowserStepCard.js";
import { GroupRowsFrame, TurnStepGroup } from "./TurnStepGroup.js";
import { chatGutter, turnActivityMetrics } from "./chat-gutter.js";
import { opensByItself } from "./turn-group-expansion.js";
import { aggregateDiffStats, exploreCollapseIcon, groupHeader } from "./turn-group-header.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { runningLabel, type BeatView } from "./rail-beat-view.js";
import { isRunning } from "./rail-beats.js";
import {
  answerStepText,
  deriveTurnRail,
  segmentHasHeader,
  stepsBesideRow
} from "./turn-timeline-segments.js";
import { uiText } from "../../i18n/ui-text.js";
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

function stepReasoning(step: ChatStepView, ctx: ReasoningContext): string | undefined {
  const index = ctx.stepIndex.get(step.id) ?? -1;
  if (ctx.live && index === ctx.activeThinkingIndex) return ctx.boundedLiveReasoning;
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
  const { chatFontSize, chatToolDensity } = useChatAppearancePrefs();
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

  const reasoningFor = (step: ChatStepView): string | undefined =>
    stepReasoning(step, {
      live,
      isHydrated,
      stepIndex,
      activeThinkingIndex,
      latestThinkingIndex,
      boundedLiveReasoning,
      messageReasoning,
      thoughtCount: displayedTurn.steps.filter((s) => s.kind === "thinking").length
    });

  const beatContext = (scope: string): BeatContext => ({
    mode,
    chatFontSize,
    density: chatToolDensity,
    scope,
    streamNotice: liveReasoningNotice
  });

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
        const group = derived.groupBeats.get(segment.id);
        if (!group) return null;
        const header = groupHeader(segment.group, segment.steps, Date.now());
        const groupId = `${presentation.turnId}:${segment.id}`;
        return (
          <TurnStepGroup
            key={segment.id}
            groupId={groupId}
            mode={mode}
            header={header}
            icon={exploreCollapseIcon(segment.steps)}
            chatFontSize={chatFontSize}
            onExpand={requestHydration}
            openByDefault={
              chatToolDensity === "detailed" || opensByItself(header.chips, liveTrailing)
            }
            liveLine={liveTrailing ? liveLineOf(segment.steps, header.runningThoughtLabel) : null}
            {...(segment.group.todo ? { plan: liveTrailing ? "active" : "done" } : {})}
            live={liveTrailing}
            hasHeader={segmentHasHeader(segment)}
            projection={group.projection}
            diff={aggregateDiffStats(segment.steps)}
            foldedCard={foldedBrowserCard(group.views, mode, chatFontSize)}
          >
            {(from) => (
              <TurnRailBeats
                context={beatContext(groupId)}
                views={group.views}
                from={from}
                live={liveTrailing}
                textOf={reasoningFor}
              />
            )}
          </TurnStepGroup>
        );
      })}
      {showSyntheticThinking ? (
        <SyntheticThinkingBeat
          context={beatContext(presentation.turnId)}
          turnId={presentation.turnId}
          text={boundedLiveReasoning ?? ""}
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

/** What a live group is doing now, in one line: the running call and its target, else the thought's clock. */
function liveLineOf(steps: readonly ChatStepView[], thoughtClock: string | null): string | null {
  const call = steps.findLast((step) => step.kind === "tool" && isRunning(step.phase));
  if (call) {
    const target = (call.activity ?? call.subtitle)?.trim();
    return target ? `${runningLabel(call)} ${target}` : runningLabel(call);
  }
  const thinking = steps.some((step) => step.kind === "thinking" && isRunning(step.phase));
  return thinking ? (thoughtClock ?? uiText("chat.thinking.thinking")) : null;
}

/** The group's last browser card, which a folded settled group keeps under its header. */
function foldedBrowserCard(
  views: readonly BeatView[],
  mode: ThemeMode,
  chatFontSize: number
): JSX.Element | null {
  const last = views.flatMap((beat) => beat.chips).findLast((chip) => chip.card);
  return last?.card ? (
    <BrowserStepCard key={last.key} mode={mode} card={last.card} chatFontSize={chatFontSize} />
  ) : null;
}

/** The placeholder beat of a live turn whose reasoning streams before any thinking step exists. */
function SyntheticThinkingBeat({
  context,
  turnId,
  text
}: {
  context: BeatContext;
  turnId: string;
  text: string;
}): JSX.Element {
  const step: ChatStepView = {
    id: `${turnId}-live-thinking`,
    kind: "thinking",
    phase: "running",
    title: uiText("chat.thinking.thinkingTitle"),
    summary: "…",
    icon: "memory"
  };
  const view: BeatView = { key: step.id, thoughtSteps: [step], chips: [] };
  return (
    <GroupRowsFrame headed={false} palette={paletteFor(context.mode)}>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        <RailBeat context={context} view={view} text={text} windowed enter={false} />
      </ul>
    </GroupRowsFrame>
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

/** Re-renders only with its own inputs (rail, reasoning stream, handlers), never with the answer's token frames. */
export const TurnSteps = memo(TurnStepsView);
