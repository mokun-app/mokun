/**
 * One beat of the rail: a dot on the group's hairline (accent and breathing while its thought
 * streams), the thought, a wrapping row of chips, the bodies of the chips the reader opened, and
 * what a row used to carry under it — browser cards, MCP app cards and the quiet retry line.
 * Prose never sits in a beat: mid-turn answers stay between groups.
 */

import type { ComponentProps, JSX, RefObject } from "react";
import { memo, useRef, useState } from "react";
import type { ChatMessage } from "../../domain/presentation.js";
import {
  fontStacks,
  opacity,
  paletteFor,
  proseMatchedSize,
  radii,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { thoughtMode, toggledThought } from "./beat-thought.js";
import { BeatThought } from "./BeatThought.js";
import { BrowserStepCard } from "./BrowserStepCard.js";
import type { ToolDensity } from "./chat-appearance-prefs.js";
import { McpAppCard } from "./McpAppCard.js";
import { useMcpAppHost } from "./mcp-app-host.js";
import { RailChip } from "./RailChip.js";
import { StopCommandButtons } from "./StopCommandButton.js";
import { useRailOpenSet } from "./RailDisclosure.js";
import { isRunning } from "./rail-beats.js";
import type { BeatView, ChipView } from "./rail-beat-view.js";
import { RetryLine } from "./RetryLine.js";
import { Reveal } from "./Reveal.js";
import { RowBodies } from "./RowBodies.js";
import { RunRounds } from "./RunRailRow.js";
import { failureHeadline, resolveRowBody, type RowBody } from "./step-body.js";
import { useStepDetailHost } from "./step-detail-host.js";
import { SubAgentRailRow } from "./SubAgentRailRow.js";
import { RAIL_PAD } from "./chat-gutter.js";
import { useBeatDot } from "./RailHairline.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

/**
 * Diameter of a beat's dot, px: odd, so on a 1x screen it centres on an odd line height exactly.
 * @provenance design
 */
const DOT_SIZE = 5;
/**
 * Height of a row of calls, px: where the dot starts before its first line is measured.
 * @provenance design
 */
const CHIP_ROW_HEIGHT = 24;

type MessageFor = (toolCallId: string) => ChatMessage | null;

export interface BeatContext {
  mode: ThemeMode;
  chatFontSize: number;
  density: ToolDensity;
  /** The key the reader's thought choices are remembered under (the group's id). */
  scope: string;
  streamNotice: string | undefined;
}

function bodyFor(view: ChipView, messageFor: MessageFor): RowBody | null {
  return view.chip.kind === "tool" || view.chip.kind === "explore"
    ? resolveRowBody(view.members, messageFor)
    : null;
}

function hasBody(view: ChipView, body: RowBody | null): boolean {
  if (view.chip.kind === "agent") return true;
  if (view.chip.kind === "run") return view.run !== undefined;
  return body !== null;
}

function ChipBody({
  context,
  view,
  body
}: {
  context: BeatContext;
  view: ChipView;
  body: RowBody | null;
}): JSX.Element | null {
  const { mode, chatFontSize } = context;
  if (view.chip.kind === "agent") {
    return (
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        <SubAgentRailRow
          mode={mode}
          chatFontSize={chatFontSize}
          agentId={view.chip.agentId}
          steps={view.members}
          phase={view.chip.phase}
        />
      </ul>
    );
  }
  if (view.chip.kind === "run") {
    return <RunRounds mode={mode} chatFontSize={chatFontSize} view={view} />;
  }
  return body ? (
    <RowBodies mode={mode} uiSize={proseMatchedSize(chatFontSize)} body={body} indent={0} />
  ) : null;
}

/** One call of the row, and the stop of the command it waits on. */
function BeatCall(props: ComponentProps<typeof RailChip>): JSX.Element {
  return (
    <>
      <RailChip {...props} />
      <StopCommandButtons steps={props.view.members} />
    </>
  );
}

/** The beat's mark on the hairline; `useBeatDot` moves it level with the beat's first line. */
function BeatDot({
  mode,
  uiSize,
  live,
  withThought,
  dot
}: {
  mode: ThemeMode;
  uiSize: number;
  live: boolean;
  withThought: boolean;
  dot: RefObject<HTMLSpanElement | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const line = withThought ? uiSize * 1.45 : CHIP_ROW_HEIGHT;
  return (
    <span
      ref={dot}
      aria-hidden="true"
      data-role="beat-dot"
      data-rail-mark=""
      {...(live ? { className: "cx-pulse" } : {})}
      style={{
        position: "absolute",
        insetInlineStart: -(RAIL_PAD + 0.5 + DOT_SIZE / 2),
        top: (line - DOT_SIZE) / 2,
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: radii.pill,
        background: live ? palette.accent : palette.railInk,
        // A resting dot is a quiet waymark beside the beat, not a bullet that leads the eye.
        opacity: live ? 1 : opacity.dimmed
      }}
    />
  );
}

function BeatCards({
  context,
  views,
  enter
}: {
  context: BeatContext;
  views: readonly ChipView[];
  enter: boolean;
}): JSX.Element | null {
  const mcpHost = useMcpAppHost();
  const cards = views.flatMap((view) => (view.card ? [view] : []));
  const apps = views.flatMap((view) =>
    view.members.flatMap((step) =>
      step.kind === "tool" &&
      step.phase === "completed" &&
      step.toolCallId &&
      step.mcpApp &&
      mcpHost
        ? [{ toolCallId: step.toolCallId, binding: step.mcpApp }]
        : []
    )
  );
  if (cards.length === 0 && apps.length === 0) return null;
  return (
    <>
      {cards.length > 0 ? (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
          {cards.map((view) =>
            view.card ? (
              <BrowserStepCard
                key={view.key}
                mode={context.mode}
                card={view.card}
                chatFontSize={context.chatFontSize}
                enter={enter}
                indent={0}
              />
            ) : null
          )}
        </ul>
      ) : null}
      {mcpHost
        ? apps.map((app) => (
            <div key={app.toolCallId} data-role="mcp-app">
              <McpAppCard
                mode={context.mode}
                toolCallId={app.toolCallId}
                binding={app.binding}
                actions={mcpHost}
              />
            </div>
          ))
        : null}
    </>
  );
}

function RailBeatView({
  context,
  view,
  text,
  windowed,
  enter
}: {
  context: BeatContext;
  view: BeatView;
  /** The beat's thought: its stream while it runs. */
  text: string;
  /** The newest thought of a live turn: it keeps its window while its tools run. */
  windowed: boolean;
  enter: boolean;
}): JSX.Element | null {
  const { mode, chatFontSize, density, scope } = context;
  const uiSize = proseMatchedSize(chatFontSize);
  const detailHost = useStepDetailHost();
  const chipsOpen = useRailOpenSet();
  const [, rerender] = useState(0);
  const messageFor: MessageFor = (id) => detailHost?.messageFor(id) ?? null;
  const streaming = view.thoughtSteps.some((step) => isRunning(step.phase));
  const beatRef = useRef<HTMLLIElement>(null);
  const dotRef = useRef<HTMLSpanElement>(null);
  const thoughtKey = `${scope}:${view.key}`;
  const mode_ = thoughtMode({
    density,
    windowed: windowed || streaming,
    open: turnGroupExpansion.thoughtOpen(thoughtKey)
  });
  // In its window (streaming, or the newest thought of a live turn) the dot holds the window's top line.
  useBeatDot(beatRef, dotRef, mode_ === "window" && text.trim() !== "");
  const shown = view.chips.filter((chip) => !chip.card);
  const withThought = view.thoughtSteps.length > 0 && (mode_ === "hidden" || text.trim() !== "");
  const retries = view.chips.filter(
    (chip) => chip.retrySteps.length > 0 && chip.chip.kind !== "run"
  );
  if (!withThought && !streaming && view.chips.length === 0) return null;
  return (
    <li
      ref={beatRef}
      {...(enter ? { className: "cx-row-in" } : {})}
      data-role="rail-beat"
      data-live={streaming}
      style={{
        position: "relative",
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: 6
      }}
    >
      <BeatDot
        mode={mode}
        uiSize={uiSize}
        live={streaming}
        withThought={withThought}
        dot={dotRef}
      />
      {view.thoughtSteps.length > 0 ? (
        <BeatThought
          mode={mode}
          uiSize={uiSize}
          text={text}
          thought={mode_}
          notice={streaming ? context.streamNotice : undefined}
          onToggle={() => {
            turnGroupExpansion.rememberThought(thoughtKey, toggledThought(mode_));
            rerender((tick) => tick + 1);
          }}
        />
      ) : null}
      {shown.length > 0 ? (
        <div
          data-role="rail-chips"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "4px 16px",
            minWidth: 0,
            fontFamily: fontStacks.chrome
          }}
        >
          {shown.map((chip) => {
            const body = bodyFor(chip, messageFor);
            return (
              <BeatCall
                key={chip.key}
                mode={mode}
                uiSize={uiSize}
                view={chip}
                open={chipsOpen.isOpen(chip.key)}
                hasBody={hasBody(chip, body)}
                failure={
                  chip.chip.phase === "failed" ? failureHeadline(body?.bodies[0] ?? null) : null
                }
                onToggle={() => chipsOpen.toggle(chip.key)}
              />
            );
          })}
        </div>
      ) : null}
      {shown.map((chip) => {
        const body = bodyFor(chip, messageFor);
        return hasBody(chip, body) ? (
          <Reveal key={chip.key} open={chipsOpen.isOpen(chip.key)}>
            <ChipBody context={context} view={chip} body={body} />
          </Reveal>
        ) : null;
      })}
      <BeatCards context={context} views={view.chips} enter={enter} />
      {retries.map((chip) => (
        <RetryLine key={chip.key} mode={mode} uiSize={uiSize} steps={chip.retrySteps} indent={0} />
      ))}
    </li>
  );
}

function sameContext(a: BeatContext, b: BeatContext): boolean {
  return (
    a.mode === b.mode &&
    a.chatFontSize === b.chatFontSize &&
    a.density === b.density &&
    a.scope === b.scope &&
    a.streamNotice === b.streamNotice
  );
}

/** A rail update re-renders only the beats that moved: a stream frame touches the thinking beat alone. */
export const RailBeat = memo(
  RailBeatView,
  (a, b) =>
    a.view === b.view &&
    a.text === b.text &&
    a.windowed === b.windowed &&
    a.enter === b.enter &&
    sameContext(a.context, b.context)
);
