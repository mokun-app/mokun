/**
 * One rail step — Swift `TurnCursorStepLine` inside `TurnAlignedRow`
 * (`TurnSegmentedTimelineSteps.swift`): the disclosure gutter, a 22×22 icon
 * cell (13 pt glyph, railInk), a 10 pt gap, then ONE line of `chatUi(fs)` text —
 * verb and the summary detail (tail-truncated) 8 pt apart and the trailing
 * cluster (`RailCluster`) on the edge. A failed step paints glyph, verb and
 * detail in full danger; a cancelled one has its own quiet glyph.
 * A step with a body (facts, output, failure, diff, pictures — see
 * `step-body.ts`) is a disclosure button with a quiet hover and a faint
 * chevron in the gutter; without one it is plain content in the rail ink with
 * the default pointer. Thinking bodies sit under the content column
 * (`TurnThinkingExpandedDetailPublic`: chatUi, railInk, 2/4 padding). Failures
 * a later step retried ride under the row as one quiet retry line (`RetryLine`).
 *
 * Labels are the runtime's `title` / `summary` scalars — never re-derived; a
 * finished step with an empty summary shows no detail.
 */

import type { JSX } from "react";
import type { CSSProperties } from "react";
import { memo, useEffect, useRef, useState } from "react";
import type { ChatStepView, PresentationPhase } from "../../domain/presentation.js";
import {
  fontStacks,
  paletteFor,
  proseMatchedSize,
  radii,
  typeScale,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { StepDiffBadges } from "./StepDiffBadges.js";
import { StepGlyph, stepGlyphKind } from "./StepGlyph.js";
import { CrossFade } from "./CrossFade.js";
import { LiveThoughtWindow } from "./LiveThoughtWindow.js";
import { Reveal } from "./Reveal.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { RowBodies } from "./RowBodies.js";
import { RetryLine } from "./RetryLine.js";
import { McpAppCard } from "./McpAppCard.js";
import { useMcpAppHost } from "./mcp-app-host.js";
import {
  detailIsCode,
  failureHeadline,
  finishedRowDetail,
  resolveRowBody,
  runningRowBody
} from "./step-body.js";
import { railRowFacts, type RailRowFacts } from "../../domain/rail-row-facts.js";
import { RailCluster } from "./RailCluster.js";
import { RailGutter, useRailOpen } from "./RailDisclosure.js";
import { useStepDetailHost } from "./step-detail-host.js";
import { uiText } from "../../i18n/ui-text.js";

export function verbForStep(step: ChatStepView): string {
  if (step.kind === "thinking") {
    return step.phase === "running" || step.phase === "pending"
      ? uiText("chat.thinking.thinking")
      : uiText("chat.thinking.thought");
  }
  if (step.phase === "running" || step.phase === "pending") {
    const title = step.title.trim();
    if (title.endsWith("…") || title.endsWith("...")) return title;
    return title ? `${title.replace(/\.*$/, "")}…` : uiText("chat.turn.working");
  }
  if (step.phase === "failed") return step.title || uiText("chat.turn.failed");
  return step.title || uiText("chat.turn.done");
}

/** The title of a row that opens reads in the secondary ink; one that cannot stays in the rail ink, like its detail. */
function verbColor(phase: PresentationPhase, mode: ThemeMode, expandable: boolean): string {
  const palette = paletteFor(mode);
  if (phase === "failed") return palette.danger;
  return expandable ? palette.inkSecondary : palette.railInk;
}

function detailColor(phase: PresentationPhase, mode: ThemeMode): string {
  const palette = paletteFor(mode);
  return phase === "failed" ? palette.danger : palette.railInk;
}

/** The programs a shell row ran, each as a small monospace chip. */
function ProgramChips({
  mode,
  programs,
  more,
  uiSize,
  fadeIn
}: {
  mode: ThemeMode;
  programs: readonly string[];
  /** Programs beyond the listed ones, drawn as "+N". */
  more: number;
  uiSize: number;
  /** The chips arrived after the row was drawn (its step settled): they fade in. */
  fadeIn: boolean;
}): JSX.Element | null {
  if (programs.length === 0) return null;
  const palette = paletteFor(mode);
  const shown = programs;
  const chip = {
    flexShrink: 0,
    padding: "0 6px",
    borderRadius: radii.inlineCode,
    background: palette.inlineCodeFill,
    fontFamily: fontStacks.mono,
    fontSize: Math.min(typeScale.caption, uiSize),
    color: palette.inkSecondary,
    whiteSpace: "nowrap"
  } as const;
  return (
    <span
      data-role="program-chips"
      {...(fadeIn ? { className: "cx-xfade-in" } : {})}
      style={{ display: "inline-flex", gap: 4, flexShrink: 0 }}
    >
      {shown.map((program) => (
        <span key={program} data-role="program-chip" style={chip}>
          {program}
        </span>
      ))}
      {more > 0 ? <span style={{ ...chip, fontFamily: fontStacks.chrome }}>+{more}</span> : null}
    </span>
  );
}

/** Verb, summary detail and the trailing cluster (program chip, outcome, diff badges, duration) of one step line. */
function StepLineContent({
  mode,
  step,
  facts,
  timed,
  uiSize,
  verbText,
  expandable
}: {
  mode: ThemeMode;
  step: ChatStepView;
  /** What the row prints besides its title (`railRowFacts`). */
  facts: RailRowFacts;
  verbText: string;
  /** The steps the row's time covers; empty for a thinking row. */
  timed: readonly ChatStepView[];
  uiSize: number;
  expandable: boolean;
}): JSX.Element {
  const { detail, outcome, programs, morePrograms } = facts;
  const additions = step.additions ?? 0;
  const deletions = step.deletions ?? 0;
  const code = detail ? detailIsCode(step, detail) : false;
  const palette = paletteFor(mode);
  const running = step.phase === "running" || step.phase === "pending";
  // What was absent when the row was drawn and arrives with the settled step fades in.
  const drawn = useRef({ outcome: outcome !== null, programs: programs.length > 0 });
  const verbColorNow = verbColor(step.phase, mode, expandable);
  const verbStyle: CSSProperties = running
    ? ({ "--cx-shimmer-base": verbColorNow, "--cx-shimmer-peak": palette.ink } as CSSProperties)
    : { color: verbColorNow };
  return (
    <>
      <span
        {...(running ? { className: "cx-shimmer-text" } : {})}
        style={{ flexShrink: 0, whiteSpace: "nowrap", ...verbStyle }}
      >
        {verbText}
      </span>
      {detail ? (
        <span
          style={{
            flex: 1,
            minWidth: 0,
            color: detailColor(step.phase, mode),
            ...(code
              ? { fontFamily: fontStacks.mono, fontSize: Math.max(typeScale.caption, uiSize - 1) }
              : {}),
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {detail}
        </span>
      ) : (
        <span style={{ flex: 1 }} />
      )}
      <RailCluster steps={timed} uiSize={uiSize}>
        <ProgramChips
          mode={mode}
          programs={programs}
          more={morePrograms}
          uiSize={uiSize}
          fadeIn={!drawn.current.programs}
        />
        {outcome ? (
          <span
            data-role="step-outcome"
            {...(drawn.current.outcome ? {} : { className: "cx-xfade-in" })}
            style={{ flexShrink: 0, whiteSpace: "nowrap", color: palette.railInk }}
          >
            {outcome}
          </span>
        ) : null}
        {step.phase !== "failed" ? (
          <StepDiffBadges mode={mode} additions={additions} deletions={deletions} />
        ) : null}
      </RailCluster>
    </>
  );
}

/**
 * One line: the disclosure gutter, the icon cell and the label with its cluster. A step with a body
 * to show makes the whole line a disclosure button (⌥-click passes `alt` to the toggle); one
 * without is plain content with the default pointer and no hover wash.
 */
function StepHeadRow({
  mode,
  step,
  uiSize,
  facts,
  timed,
  verbText,
  disclosure
}: {
  mode: ThemeMode;
  step: ChatStepView;
  uiSize: number;
  facts: RailRowFacts;
  verbText: string;
  timed: readonly ChatStepView[];
  disclosure?: { open: boolean; toggle: (alt: boolean) => void };
}): JSX.Element {
  const lineStyle = {
    minWidth: 0,
    minHeight: turnActivityMetrics.rowMinHeight,
    display: "flex",
    alignItems: "center",
    fontFamily: fontStacks.chrome,
    fontSize: uiSize,
    lineHeight: 1.2,
    color: paletteFor(mode).railInk
  } as const;
  const content = (
    <>
      <RailGutter
        mode={mode}
        expandable={disclosure !== undefined}
        open={disclosure?.open === true}
      />
      <span
        aria-hidden="true"
        style={{
          position: "relative",
          width: turnActivityMetrics.columnWidth,
          height: turnActivityMetrics.rowMinHeight,
          marginInlineEnd: turnActivityMetrics.iconTextGap,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center"
        }}
      >
        <CrossFade
          id={stepGlyphKind(step)}
          ghostStyle={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}
        >
          <StepGlyph mode={mode} step={step} />
        </CrossFade>
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 }}>
        <StepLineContent
          mode={mode}
          step={step}
          facts={facts}
          timed={timed}
          uiSize={uiSize}
          verbText={verbText}
          expandable={disclosure !== undefined}
        />
      </span>
    </>
  );
  if (!disclosure) {
    return (
      <div className="cx-rail-line" style={{ ...lineStyle, cursor: "default" }}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      className="cx-hover-row cx-rail-line"
      aria-expanded={disclosure.open}
      onClick={(event) => disclosure.toggle(event.altKey)}
      style={{
        ...lineStyle,
        // The hover wash reaches past the line; the negative margin keeps the content aligned.
        paddingInline: 4,
        marginInline: -4,
        border: 0,
        borderRadius: radii.row,
        background: "transparent",
        textAlign: "start",
        cursor: "default"
      }}
    >
      {content}
    </button>
  );
}

/** The thought under a thinking row: the streaming window while it runs, the opened markdown after. */
function ThoughtBody({
  mode,
  uiSize,
  indent,
  text,
  live,
  fadeIn,
  full,
  onFullChange
}: {
  mode: ThemeMode;
  uiSize: number;
  indent: number;
  text: string;
  live: boolean;
  /** The reader opened it: its content fades in. */
  fadeIn: boolean;
  /** A running thought shows its whole text, not its last lines. */
  full: boolean;
  onFullChange: (full: boolean) => void;
}): JSX.Element {
  if (live) {
    return (
      <div
        {...(fadeIn ? { className: "cx-xfade-in" } : {})}
        style={{ marginInlineStart: indent, padding: "2px 0 4px" }}
      >
        <LiveThoughtWindow
          mode={mode}
          text={text}
          uiSize={uiSize}
          full={full}
          onFullChange={onFullChange}
        />
      </div>
    );
  }
  return (
    <div
      data-role="thinking-body"
      style={{ marginInlineStart: indent, padding: "2px 0 4px", maxHeight: 320, overflowY: "auto" }}
    >
      <MarkdownRenderer mode={mode} text={text} fontSize={uiSize} chrome="rail" />
    </div>
  );
}

/**
 * A thought that ended while its group stays live: its window leaves by folding its height away,
 * not by vanishing in one frame, so the answer starting right under it never jumps. It mounts as
 * the live window it replaces (same text, same frame) and closes on the next effect.
 */
function EndedThought({
  mode,
  uiSize,
  indent,
  text
}: {
  mode: ThemeMode;
  uiSize: number;
  indent: number;
  text: string;
}): JSX.Element {
  const [open, setOpen] = useState(true);
  useEffect(() => setOpen(false), []);
  return (
    <Reveal open={open}>
      <ThoughtBody
        mode={mode}
        uiSize={uiSize}
        indent={indent}
        text={text}
        live={true}
        fadeIn={false}
        full={false}
        onFullChange={() => undefined}
      />
    </Reveal>
  );
}

/** What the row prints besides its title: one `railRowFacts` call for every kind of tool row. */
function stepRowFacts(
  step: ChatStepView,
  memberSteps: readonly ChatStepView[],
  detail: string | null
): RailRowFacts {
  return railRowFacts({
    title: verbForStep(step),
    detail,
    programs:
      step.kind === "tool"
        ? memberSteps.flatMap((member) => (member.program ? [member.program] : []))
        : [],
    outcome: step.outcome,
    running: step.phase === "running" || step.phase === "pending",
    failed: step.phase === "failed" || step.phase === "cancelled",
    merged: memberSteps.length > 1
  });
}

type McpAppSlot = {
  toolCallId: string;
  binding: NonNullable<ChatStepView["mcpApp"]>;
  host: NonNullable<ReturnType<typeof useMcpAppHost>>;
};

/** The interactive card a completed tool step hands over, when a host is mounted. */
function mcpAppFor(step: ChatStepView, host: ReturnType<typeof useMcpAppHost>): McpAppSlot | null {
  return step.kind === "tool" &&
    step.phase === "completed" &&
    step.toolCallId &&
    step.mcpApp &&
    host
    ? { toolCallId: step.toolCallId, binding: step.mcpApp, host }
    : null;
}

type StepDetailHost = ReturnType<typeof useStepDetailHost>;
type RowBody = ReturnType<typeof resolveRowBody>;

/** The body a tool row opens onto: settled rows read their results, running ones their live state. */
function bodyForRow(
  step: ChatStepView,
  members: readonly ChatStepView[] | undefined,
  detailHost: StepDetailHost,
  thoughtText: string | undefined
): RowBody | null {
  const running = step.phase === "running" || step.phase === "pending";
  if (step.kind !== "tool") return null;
  return !running
    ? resolveRowBody(members ?? [step], (id) => detailHost?.messageFor(id) ?? null, thoughtText)
    : runningRowBody(step, thoughtText);
}

/** The line a row prints after its verb: live activity, a failure headline, or the finished summary. */
function detailForRow(
  step: ChatStepView,
  body: RowBody | null,
  detailHost: StepDetailHost
): string | null {
  const summaryLine = finishedRowDetail(
    step,
    step.toolCallId ? (detailHost?.messageFor(step.toolCallId) ?? null) : null
  );
  if (step.phase === "running" || step.phase === "pending")
    return step.activity ?? step.subtitle ?? null;
  return step.phase === "failed"
    ? (failureHeadline(body?.bodies[0] ?? null) ?? summaryLine)
    : summaryLine;
}

/** The quiet note under a thinking row. */
function ReasoningNote({
  mode,
  uiSize,
  indent,
  text
}: {
  mode: ThemeMode;
  uiSize: number;
  indent: number;
  text: string;
}): JSX.Element {
  return (
    <div
      role="note"
      style={{
        marginInlineStart: indent,
        fontFamily: fontStacks.chrome,
        fontSize: uiSize - 3,
        lineHeight: 1.4,
        color: paletteFor(mode).railInk
      }}
    >
      {text}
    </div>
  );
}

function TurnStepRowView({
  mode,
  step,
  chatFontSize,
  reasoning,
  reasoningNotice,
  members,
  thoughtText,
  retries,
  thoughtClock,
  enter = false,
  leaving = false
}: {
  mode: ThemeMode;
  step: ChatStepView;
  chatFontSize: number;
  reasoning?: string;
  reasoningNotice?: string;
  /** The tool steps a merged row stands for; the step itself when omitted. */
  members?: readonly ChatStepView[];
  /** Thoughts carried by this tool row, shown above its own body when opened. */
  thoughtText?: string;
  /** Failed steps a later step retried; one quiet line under the row. */
  retries?: readonly ChatStepView[];
  /** The ticking clock of the live thought, said here while its group is open (rule C7). */
  thoughtClock?: string;
  /** The row was appended to a live open group: it fades in once. */
  enter?: boolean;
  /** A live pulse that handed over to its rail row: it fades out over its last frame. */
  leaving?: boolean;
}): JSX.Element {
  const uiSize = proseMatchedSize(chatFontSize);
  const contentLeading = turnActivityMetrics.contentLeading;
  const running = step.phase === "running" || step.phase === "pending";
  const mcpApp = mcpAppFor(step, useMcpAppHost());
  const detailHost = useStepDetailHost();
  const body = bodyForRow(step, members, detailHost, thoughtText);
  const bodyState = useRailOpen();
  const bodyOpen = bodyState.open;
  const [thoughtOpen, setThoughtOpen] = useState(true);
  const [thoughtFull, setThoughtFull] = useState(false);
  // A body the reader opens fades in; one that is there when the row is drawn does not.
  const [toggled, setToggled] = useState(false);
  const liveThought = step.kind === "thinking" && running && Boolean(reasoning);
  const thoughtShown =
    step.kind === "thinking" && Boolean(reasoning) && (!liveThought || thoughtOpen);
  // A thought's one-line summary is its first sentence: it says nothing the printed thought does not.
  const detail = thoughtShown ? null : detailForRow(step, body, detailHost);
  const memberSteps = members ?? [step];
  const facts = stepRowFacts(step, memberSteps, detail);
  const lastLiveThought = useRef("");
  if (liveThought) lastLiveThought.current = thoughtOpen ? (reasoning ?? "") : "";
  const endedThought =
    step.kind === "thinking" && !liveThought && !thoughtShown ? lastLiveThought.current : "";
  const disclosure = body
    ? {
        open: bodyOpen,
        toggle: () => {
          setToggled(true);
          bodyState.toggle();
        }
      }
    : liveThought
      ? {
          open: thoughtOpen,
          // ⌥-click on the title opens the whole thought; a plain click keeps open and shut.
          toggle: (alt: boolean) => {
            setToggled(true);
            if (alt) {
              setThoughtOpen(true);
              setThoughtFull(!thoughtFull);
            } else setThoughtOpen(!thoughtOpen);
          }
        }
      : undefined;
  return (
    <li
      {...(enter || leaving ? { className: enter ? "cx-row-in" : "cx-xfade-out" } : {})}
      data-kind={step.kind}
      data-phase={step.phase}
      style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}
    >
      <StepHeadRow
        mode={mode}
        step={step}
        uiSize={uiSize}
        facts={facts}
        timed={step.kind === "tool" ? memberSteps : running ? [] : [step]}
        verbText={liveThought && thoughtClock ? thoughtClock : verbForStep(step)}
        {...(disclosure ? { disclosure } : {})}
      />
      {thoughtShown ? (
        <ThoughtBody
          mode={mode}
          uiSize={uiSize}
          indent={contentLeading}
          text={reasoning ?? ""}
          live={liveThought}
          fadeIn={toggled}
          full={thoughtFull}
          onFullChange={setThoughtFull}
        />
      ) : null}
      {endedThought ? (
        <EndedThought mode={mode} uiSize={uiSize} indent={contentLeading} text={endedThought} />
      ) : null}
      {step.kind === "thinking" && reasoningNotice ? (
        <ReasoningNote mode={mode} uiSize={uiSize} indent={contentLeading} text={reasoningNotice} />
      ) : null}
      <Reveal open={Boolean(body) && bodyOpen}>
        {body ? (
          <RowBodies mode={mode} uiSize={uiSize} body={body} indent={contentLeading} />
        ) : null}
      </Reveal>
      {retries && retries.length > 0 ? (
        <RetryLine mode={mode} uiSize={uiSize} steps={retries} indent={contentLeading} />
      ) : null}
      {mcpApp ? (
        <div data-role="mcp-app" style={{ marginInlineStart: contentLeading }}>
          <McpAppCard
            mode={mode}
            toolCallId={mcpApp.toolCallId}
            binding={mcpApp.binding}
            actions={mcpApp.host}
          />
        </div>
      ) : null}
    </li>
  );
}

/** Parsed steps keep identity while unchanged, so a rail update re-renders only the rows that moved. */
export const TurnStepRow = memo(TurnStepRowView);
