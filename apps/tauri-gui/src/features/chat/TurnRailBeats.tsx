import type { JSX } from "react";
import { useRef } from "react";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { turnActivityMetrics } from "./chat-gutter.js";
import { RailBeat, type BeatContext } from "./RailBeat.js";
import type { ChatStepView } from "../../domain/presentation.js";
import type { BeatView } from "./rail-beat-view.js";

/**
 * Which beats appeared after the group was first drawn: only those fade in, and only while the
 * group is live. The first draw, a revealed fold (`from` falls) and a restored turn play none.
 * A beat's verdict is made once, so a re-render during its fade does not cut it.
 */
function useAppendedKeys(from: number, live: boolean): (key: string) => boolean {
  const verdicts = useRef<Map<string, boolean> | null>(null);
  const lastFrom = useRef(from);
  const first = verdicts.current === null;
  if (verdicts.current === null) verdicts.current = new Map();
  const map = verdicts.current;
  const revealed = from < lastFrom.current;
  // A revealed fold mounts beats that were hidden: none of them, entered before or not, fades again.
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

/** The beats of one group from `from` on; the newest thought of a live group keeps its window. */
export function TurnRailBeats({
  context,
  views,
  from,
  live,
  textOf
}: {
  context: BeatContext;
  views: BeatView[];
  /** The thought text of one step: its stream while it runs. */
  textOf: (step: ChatStepView) => string | undefined;
  from: number;
  live: boolean;
}): JSX.Element {
  const entering = useAppendedKeys(from, live);
  const windowed = live ? views.findLastIndex((view) => view.thoughtSteps.length > 0) : -1;
  return (
    // Swift `TurnBeatList` VStack(spacing: beatSpacing); beats share the header's column.
    <ul
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        display: "flex",
        flexDirection: "column",
        gap: turnActivityMetrics.beatSpacing
      }}
    >
      {views.slice(from).map((view, index) => (
        <RailBeat
          key={view.key}
          context={context}
          view={view}
          text={view.thoughtSteps.map(textOf).filter(Boolean).join("\n\n")}
          windowed={from + index === windowed}
          enter={entering(view.key)}
        />
      ))}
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
