/**
 * The per-flush half of the timeline. Token frames (~20-30 Hz) grow the
 * streaming answer and the streaming reasoning; both reach their painters
 * through context, so the memoized timeline frame and the settled rows between
 * the shell and these two leaves never re-render for a frame. `LiveTail`
 * paints the answer; `LiveRail` is the only
 * consumer of the reasoning stream.
 */

import type { JSX, ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { MIN_REVEAL_CHARS_PER_SECOND } from "./streaming-markdown-reveal.js";
import { StreamingAnswer, type StreamRevealMode } from "./StreamingAnswer.js";
import { TurnSteps } from "./TurnSteps.js";

const StreamingTextContext = createContext<string | null>(null);
const StreamingReasoningContext = createContext<string | null>(null);

export function LiveStreamProvider({
  text,
  reasoning,
  children
}: {
  text: string | null;
  reasoning: string | null;
  children: ReactNode;
}): JSX.Element {
  return (
    <StreamingTextContext.Provider value={text}>
      <StreamingReasoningContext.Provider value={reasoning}>
        {children}
      </StreamingReasoningContext.Provider>
    </StreamingTextContext.Provider>
  );
}

/** The live rail: re-renders with the reasoning stream, otherwise only when the rail itself changes. */
export function LiveRail({ mode, turn }: { mode: ThemeMode; turn: unknown }): JSX.Element {
  const reasoning = useContext(StreamingReasoningContext);
  return (
    <TurnSteps
      mode={mode}
      turn={turn}
      live={true}
      {...(reasoning !== null ? { streamingReasoning: reasoning } : {})}
    />
  );
}

/** The streaming answer. Text deltas arrive faster than frames paint: one layout read/write per frame. */
export function LiveTail({
  mode,
  revealMode,
  fontSize,
  onSettling,
  onStreaming,
  settleAllowed = true
}: {
  mode: ThemeMode;
  revealMode: StreamRevealMode;
  fontSize: number;
  /** The text of a finished stream whose unrevealed rest is still being painted, else null. */
  onSettling?: (settlingText: string | null) => void;
  /** Called whenever streamed text is on screen: the transcript as it stood while the answer was still uncommitted. */
  onStreaming?: (text: string) => void;
  /** False once the committed row does not continue the streamed text: the tail drops at once. */
  settleAllowed?: boolean;
}): JSX.Element | null {
  const text = useContext(StreamingTextContext);
  const settle = useSettlingTail(text, revealMode, settleAllowed);
  const shown = text !== null && hasContent(text) ? text : null;
  useLayoutEffect(() => {
    onSettling?.(settle.text);
    return () => onSettling?.(null);
  }, [settle.text, onSettling]);
  useLayoutEffect(() => {
    if (shown !== null) onStreaming?.(shown);
  }, [shown, onStreaming]);
  // Streaming text updates per flush; screen readers get the committed message
  // instead of a 20 Hz announcement stream.
  const answer = shown ?? settle.text;
  return answer ? (
    <StreamingAnswer
      mode={mode}
      text={answer}
      revealMode={revealMode}
      fontSize={fontSize}
      final={shown === null}
      onRevealed={settle.onRevealed}
    />
  ) : null;
}

/** @provenance cap - scheduling slack on top of the paced reveal time */
const SETTLE_SLACK_MS = 200;

const hasContent = (text: string): boolean => /\S/u.test(text);

/**
 * When the stream ends while its text is only partly painted, the committed row
 * (hidden by the caller meanwhile) would show the rest at once. The last streamed
 * text stays mounted until the reveal reaches it.
 */
function useSettlingTail(
  text: string | null,
  revealMode: StreamRevealMode,
  allowed: boolean
): { text: string | null; onRevealed: (revealed: boolean) => void } {
  const last = useRef<string | null>(null);
  const revealed = useRef(true);
  const [, rerender] = useState(0);
  if (text !== null && hasContent(text)) last.current = text;
  const settling =
    text === null && allowed && revealMode !== "instant" && !revealed.current ? last.current : null;
  const onRevealed = useCallback((done: boolean): void => {
    const was = revealed.current;
    revealed.current = done;
    if (done && !was) rerender((n) => n + 1);
  }, []);
  useEffect(() => {
    if (text === null && settling === null) last.current = null;
  }, [text, settling]);
  // The committed answer is held back while settling, so the window is bounded:
  // by the slowest reveal pace over the whole text (doubled for slow frames) and
  // it ends at once when the document is hidden (no animation frames run).
  useEffect(() => {
    if (settling === null) return;
    const end = (): void => {
      revealed.current = true;
      rerender((n) => n + 1);
    };
    if (document.hidden) {
      end();
      return;
    }
    const boundMs = (2000 * settling.length) / MIN_REVEAL_CHARS_PER_SECOND + SETTLE_SLACK_MS;
    const timer = setTimeout(end, boundMs);
    document.addEventListener("visibilitychange", end, { once: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", end);
    };
  }, [settling]);
  return { text: settling, onRevealed };
}
