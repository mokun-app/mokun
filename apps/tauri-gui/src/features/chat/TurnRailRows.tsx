import { Fragment, useLayoutEffect, useRef, useState, type JSX } from "react";
import type { ChatStepView } from "../../domain/presentation.js";
import {
  motionDuration,
  paletteFor,
  proseMatchedSize,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import type { RailRowView } from "./rail-row-view.js";
import { BrowserStepCard } from "./BrowserStepCard.js";
import { isBrowserCardStep } from "./rail-rows.js";
import { RetryLine } from "./RetryLine.js";
import { RunRailRow } from "./RunRailRow.js";
import { SubAgentRailRow } from "./SubAgentRailRow.js";
import { TurnStepRow } from "./TurnStepRow.js";

/**
 * Which rows appeared after the group was first drawn: only those fade in, and only while the
 * group is live. The first draw, a revealed fold (`from` falls) and a restored turn play none.
 * A row's verdict is made once, so a re-render during its fade does not cut it.
 */
function useAppendedKeys(from: number, live: boolean): (key: string) => boolean {
  const verdicts = useRef<Map<string, boolean> | null>(null);
  const lastFrom = useRef(from);
  const first = verdicts.current === null;
  if (verdicts.current === null) verdicts.current = new Map();
  const map = verdicts.current;
  const revealed = from < lastFrom.current;
  // A revealed fold mounts rows that were hidden: none of them, entered before or not, fades again.
  if (revealed) for (const key of map.keys()) map.set(key, false);
  const allowed = live && !first && !revealed;
  lastFrom.current = from;
  return (key) => {
    const known = map.get(key);
    if (known !== undefined) return known;
    map.set(key, allowed);
    return allowed;
  };
}

/**
 * Rows that slide out of a live group's window into "N earlier steps": each fades out on the quick
 * token above the rows while the fold's count changes, instead of unmounting at once.
 */
function useLeavingRows(views: RailRowView[], from: number, live: boolean): RailRowView[] {
  const last = useRef({ from, views });
  const [leaving, setLeaving] = useState<RailRowView[]>([]);
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { from, views };
    if (!live || from <= before.from) return;
    const kept = new Set(views.slice(from).map((view) => view.key));
    const gone = views
      .slice(before.from, from)
      .filter((view) => view.row.kind === "tool" && !kept.has(view.key));
    if (gone.length === 0) return;
    setLeaving((now) => [...now.filter((view) => !kept.has(view.key)), ...gone]);
    window.setTimeout(
      () => setLeaving((now) => now.filter((view) => !gone.includes(view))),
      motionDuration.quick
    );
  }, [views, from, live]);
  return leaving;
}

interface RailRowContext {
  mode: ThemeMode;
  chatFontSize: number;
  collapsible: boolean;
  entering: (key: string) => boolean;
  thoughtsOf: (view: RailRowView, collapsible: boolean) => string;
}

/** One rail row of a group, keyed by its view: a plain call (not a component) so siblings keep their element types. */
function railRowFor(
  view: RailRowView,
  { mode, chatFontSize, collapsible, entering, thoughtsOf }: RailRowContext
): JSX.Element {
  if (view.row.kind === "thought") {
    const reasoning = thoughtsOf(view, collapsible);
    return (
      <TurnStepRow
        key={view.key}
        mode={mode}
        step={view.head}
        chatFontSize={chatFontSize}
        enter={entering(view.key)}
        {...(reasoning ? { reasoning } : {})}
      />
    );
  }
  if (view.row.kind === "run") {
    return (
      <RunRailRow
        key={view.key}
        mode={mode}
        chatFontSize={chatFontSize}
        view={view}
        enter={entering(view.key)}
      />
    );
  }
  if (view.row.kind === "agent") {
    // The agent card has no thought slot: its thoughts keep their own row above it.
    const firstThought = view.thoughtSteps[0];
    const reasoning = firstThought ? thoughtsOf(view, collapsible) : "";
    return (
      <Fragment key={view.key}>
        {firstThought ? (
          <TurnStepRow
            mode={mode}
            step={firstThought}
            chatFontSize={chatFontSize}
            {...(reasoning ? { reasoning } : {})}
          />
        ) : null}
        <SubAgentRailRow
          mode={mode}
          chatFontSize={chatFontSize}
          agentId={view.row.agentId}
          steps={view.members}
          phase={view.row.phase}
        />
        {view.retrySteps.length > 0 ? (
          <li>
            <RetryLine
              mode={mode}
              uiSize={proseMatchedSize(chatFontSize)}
              steps={view.retrySteps}
            />
          </li>
        ) : null}
      </Fragment>
    );
  }
  const card = view.head.browser?.card;
  if (card && isBrowserCardStep(view.head)) {
    return (
      <BrowserStepCard
        key={view.key}
        mode={mode}
        card={card}
        chatFontSize={chatFontSize}
        enter={entering(view.key)}
      />
    );
  }
  const thoughtText = thoughtsOf(view, true);
  return (
    <TurnStepRow
      key={view.key}
      mode={mode}
      step={view.head}
      chatFontSize={chatFontSize}
      enter={entering(view.key)}
      members={view.members}
      {...(view.retrySteps.length > 0 ? { retries: view.retrySteps } : {})}
      {...(thoughtText ? { thoughtText } : {})}
    />
  );
}

/** The rows of one group from `from` on, plus the running thought's live line. */
export function TurnRailRows({
  mode,
  chatFontSize,
  views,
  from,
  liveThought,
  thoughtClock,
  collapsible,
  thoughtsOf,
  liveReasoning,
  liveReasoningNotice
}: {
  mode: ThemeMode;
  chatFontSize: number;
  views: RailRowView[];
  from: number;
  liveThought: ChatStepView | undefined;
  /** The live thought's ticking clock; set while the group is open (the header then trails none). */
  thoughtClock?: string | undefined;
  collapsible: boolean;
  thoughtsOf: (view: RailRowView, collapsible: boolean) => string;
  liveReasoning: string | undefined;
  liveReasoningNotice: string | undefined;
}): JSX.Element {
  const entering = useAppendedKeys(from, !collapsible);
  const leaving = useLeavingRows(views, from, !collapsible);
  const rowContext = { mode, chatFontSize, collapsible, entering, thoughtsOf };
  const liveThoughtRow = liveThought ? (
    <TurnStepRow
      key={liveThought.id}
      mode={mode}
      step={liveThought}
      chatFontSize={chatFontSize}
      enter={entering(liveThought.id)}
      {...(thoughtClock ? { thoughtClock } : {})}
      {...(liveReasoning !== undefined ? { reasoning: liveReasoning } : {})}
      {...(liveReasoningNotice !== undefined ? { reasoningNotice: liveReasoningNotice } : {})}
    />
  ) : null;
  return (
    // Swift rail VStack(spacing: rowSpacing); rows share the header's column.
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
      {/* One keyed list: the live thought and its finished row share a step id, so the row keeps
          its element when the thought settles and only its window closes. */}
      {[
        ...leaving.map((view) => (
          <TurnStepRow
            key={`leaving-${view.key}`}
            mode={mode}
            step={view.head}
            chatFontSize={chatFontSize}
            members={view.members}
            leaving
          />
        )),
        ...views.slice(from).map((view) => railRowFor(view, rowContext)),
        ...(liveThoughtRow ? [liveThoughtRow] : [])
      ]}
    </ul>
  );
}

/** Status lines under the rail while a collapsed turn's thinking loads or fails to. */
export function HydrationNotes({
  mode,
  loading,
  failed
}: {
  mode: ThemeMode;
  loading: boolean;
  failed: boolean;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const note = (key: "chat.turn.loadingThinking" | "chat.turn.thinkingLoadFailed"): JSX.Element => (
    <div
      role="status"
      style={{
        padding: `0 0 0 ${turnActivityMetrics.contentLeading}px`,
        ...sizeStyle("caption"),
        color: palette.railInk
      }}
    >
      {uiText(key)}
    </div>
  );
  return (
    <>
      {loading ? note("chat.turn.loadingThinking") : null}
      {failed ? note("chat.turn.thinkingLoadFailed") : null}
    </>
  );
}
