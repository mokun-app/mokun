/**
 * Virtualized-transcript placeholder structure with real grouping and scroll
 * anchoring. Rows render in wire order through `MessageRows`; the grouping
 * rule ported in this slice is turn-span ownership (mirroring
 * `listUserTurnSpans` in the runtime migration plane). The turn rail —
 * `liveTurn` while live, the span's final assistant `turnPresentation` when
 * finished — is the ONE ordering owner of a user turn: thinking, tools and
 * mid-turn prose (`answer` steps) in the order they happened. Within an owned
 * span, standalone tool rows, reasoning-only assistants and assistant rows
 * whose prose the rail already paints are suppressed (Swift
 * `conversationTurnView` `coveredAnswers`); only a finished turn's final
 * answer stays a row, below its rail. Web citations of suppressed tool rows
 * move onto the answer row (`turn-citations.ts`). The live order is rail →
 * streaming answer → one row per running tool (`TurnLivePulse`). System
 * notice filtering (restored-session/legacy noise) stays deferred to the
 * notice plane — rows render as-is rather than matching harness strings.
 *
 * Rows are not virtualized: off-screen rows skip layout and paint through
 * `content-visibility` (`.cx-message-row`), prepended pages keep the reading
 * row in place (`use-prepend-anchor.ts`), and the scroll container, pin
 * policy, and jump-to-latest affordance live here.
 */

import { prefersReducedMotion } from "../../ui/accessibility/prefers-reduced-motion.js";
import type { JSX, ReactNode, RefObject } from "react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fontStacks,
  paletteFor,
  typeScale,
  withAlpha,
  type ThemeMode,
  radii,
  elevation,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { bottomScrollTop, isNearBottom, jumpScrollBehavior } from "./chat-scroll-anchor.js";
import { usePrependAnchor } from "./use-prepend-anchor.js";
import { useOlderPaging } from "./use-older-paging.js";
import { SubAgentRailProvider } from "./SubAgentRailRow.js";
import { MessageRows, type MessageActionHandlers } from "./MessageRows.js";
import type { StreamRevealMode } from "./StreamingAnswer.js";
import { TurnLivePulse } from "./TurnSteps.js";
import { readCachedChatMessage } from "../../domain/presentation.js";
import { StepDetailProvider } from "./step-detail-host.js";
import { LiveRail, LiveStreamProvider, LiveTail } from "./LiveStream.js";
import { useChatAppearancePrefs } from "./use-chat-appearance-prefs.js";
import type { SubAgentView } from "../../domain/sub-agents.js";
import { OUTLINE_DASH, readConversationOutline } from "../../domain/conversation-outline.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { buildTimelineRows } from "./timeline-rows.js";
import { OutlineToc } from "./OutlineToc.js";
import { uiText } from "../../i18n/ui-text.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";

/** Older pages fetched at most per outline jump to an anchor outside the window. */
const OUTLINE_JUMP_PAGE_LIMIT = 10;

/** Transcript content fades out over the top 21px, so scrolled content dissolves into the paper. */
const TOP_FADE_MASK = {
  maskImage: "linear-gradient(to bottom, transparent 0, #000 21px)",
  WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 21px)"
} as const;

export interface ChatTimelineProps {
  mode: ThemeMode;
  messages: unknown[];
  liveTurn: unknown | null;
  streamingText: string | null;
  streamingReasoning?: string | null;
  actions?: MessageActionHandlers;
  /** In-thread find target; scrolls the matched row into view when it changes. */
  focusMessageId?: string | null;
  /** The focused chat: its stream and settling answer never outlive a switch to another chat. */
  sessionId?: string | null;
  /** Smooth typewriter vs snap reveal — defaults to Appearance prefs. */
  streamRevealMode?: StreamRevealMode;
  /** Show read-aloud when the capability plane allows it. */
  readAloudAvailable?: boolean;
  /** Decoded `activeSubAgents` (live action for running sub-agent accordions). */
  activeSubAgents?: SubAgentView[];
  /** Runtime `conversationOutline` scalar — the floating table of contents. */
  outline?: unknown;
  /** Loads one older page (an outline anchor may sit before the loaded window). */
  onLoadOlder?: (() => Promise<void>) | undefined;
  olderAvailable?: boolean;
}

type TimelineFrameProps = Omit<ChatTimelineProps, "streamingText" | "streamingReasoning">;

/**
 * Token frames reach only `LiveRail` / `LiveTail` (through context); the frame
 * and the settled rows below it are memoized on their own props.
 */
export function ChatTimeline({
  streamingText,
  streamingReasoning,
  ...frame
}: ChatTimelineProps): JSX.Element {
  return (
    <LiveStreamProvider text={streamingText} reasoning={streamingReasoning ?? null}>
      <TimelineStepDetails
        messages={frame.messages}
        {...(frame.actions ? { actions: frame.actions } : {})}
      >
        <TimelineFrame {...frame} />
      </TimelineStepDetails>
    </LiveStreamProvider>
  );
}

/** Owned tool rows are suppressed from the visible rows, yet their expand body feeds the rail. */
function TimelineStepDetails({
  messages,
  actions,
  children
}: Pick<ChatTimelineProps, "messages" | "actions"> & { children: ReactNode }): JSX.Element {
  const toolMessages = useMemo(
    () => messages.flatMap((raw) => readCachedChatMessage(raw) ?? []),
    [messages]
  );
  return (
    <StepDetailProvider messages={toolMessages} fetchFull={actions?.fetchMessageDetails}>
      {children}
    </StepDetailProvider>
  );
}

const NO_ROSTER: SubAgentView[] = [];

const collapseSpace = (text: string): string => text.replace(/\s+/gu, " ").trim();

/**
 * The settled answer is the assistant row that was not in the transcript while
 * the stream was still uncommitted. The tail may stand in for it only while the
 * row continues what was streamed; otherwise the row shows at once.
 */
function settledAnswerIndex<T extends { id?: unknown; role?: unknown; text?: unknown }>(
  rows: T[],
  streamed: { rows: ReadonlyArray<T>; text: string } | null
): { index: number; revealing: boolean } | null {
  if (streamed === null) return null;
  const before = new Set(streamed.rows.map((row) => row.id));
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row?.role === "assistant" && !before.has(row.id)) {
      const text = typeof row.text === "string" ? collapseSpace(row.text) : "";
      return { index, revealing: text.startsWith(collapseSpace(streamed.text)) };
    }
  }
  return null;
}

/** The committed answer is held back while its stream is still revealing it. */
function useSettledAnswerHold<T extends { id?: unknown; role?: unknown; text?: unknown }>(
  visible: T[]
) {
  const [settling, setSettling] = useState<string | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const streamed = useRef<{ rows: ReadonlyArray<T>; text: string } | null>(null);
  const onStreaming = useCallback((text: string): void => {
    streamed.current = { rows: visibleRef.current, text };
  }, []);
  const answer = settledAnswerIndex(visible, streamed.current);
  const rows =
    settling !== null && answer?.revealing
      ? [...visible.slice(0, answer.index), ...visible.slice(answer.index + 1)]
      : visible;
  return {
    rows,
    tail: { onSettling: setSettling, onStreaming, settleAllowed: answer?.revealing ?? true }
  };
}

function LoadEarlierButton({
  mode,
  loading,
  onClick
}: {
  mode: ThemeMode;
  loading: boolean;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", justifyContent: "center", margin: "0 auto 8px" }}>
      <button
        type="button"
        disabled={loading}
        onClick={onClick}
        style={{
          ...sizeStyle("caption", "semibold"),
          color: palette.inkSecondary,
          padding: "4px 12px",
          borderRadius: radii.pill,
          border: `1px solid ${palette.borderSoft}`,
          background: withAlpha(palette.panelMuted, 0.8)
        }}
      >
        {uiText("chat.view.loadEarlier")}
      </button>
    </div>
  );
}

/**
 * Keeps the tail pinned while either box resizes: the viewport (find bar, composer growth, window
 * resize) or the content (streamed text, a thought folding). The observer callback runs after
 * layout and before paint, so a pin from an effect would paint one frame unpinned first.
 */
function usePinOnResize(
  boxes: ReadonlyArray<RefObject<HTMLElement | null>>,
  pinned: boolean,
  pin: () => void
): void {
  useEffect(() => {
    if (!pinned || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(pin);
    for (const box of boxes) if (box.current) observer.observe(box.current);
    return () => observer.disconnect();
    // The refs are stable; their elements are read when the pin starts.
  }, [pinned, pin]);
}

const TimelineFrame = memo(TimelineFrameView);

/** The turn still streaming: rail, answer and pulse. */
function LiveTurn({
  mode,
  revealMode,
  chatFontSize,
  onSettling,
  onStreaming,
  settleAllowed,
  live
}: {
  mode: ThemeMode;
  revealMode: StreamRevealMode;
  chatFontSize: number;
  onSettling: (settlingText: string | null) => void;
  onStreaming: (text: string) => void;
  settleAllowed: boolean;
  live?: unknown;
}): JSX.Element {
  return (
    <>
      {live ? <LiveRail mode={mode} turn={live} /> : null}
      <LiveTail
        mode={mode}
        revealMode={revealMode}
        fontSize={chatFontSize}
        onSettling={onSettling}
        onStreaming={onStreaming}
        settleAllowed={settleAllowed}
      />
      {live ? <TurnLivePulse mode={mode} turn={live} /> : null}
    </>
  );
}

/** The conversation outline, and whether the frame is wide enough to draw it beside the transcript. */
function useOutlineFit(outline: unknown) {
  const outlineEntries = useMemo(() => readConversationOutline(outline), [outline]);
  const [frameRef, frameWidth] = useElementWidth<HTMLDivElement>();
  const showOutline =
    outlineEntries !== null &&
    (frameWidth === null || frameWidth >= OUTLINE_DASH.minTranscriptWidth);
  return { outlineEntries, frameRef, showOutline };
}

function TimelineFrameView({
  mode,
  messages,
  liveTurn,
  actions,
  focusMessageId,
  sessionId,
  streamRevealMode,
  readAloudAvailable = false,
  activeSubAgents,
  outline,
  onLoadOlder,
  olderAvailable = false
}: TimelineFrameProps): JSX.Element {
  const palette = paletteFor(mode);
  const prefs = useChatAppearancePrefs();
  const revealMode = streamRevealMode ?? prefs.chatStreamRevealMode;
  const chatFontSize = prefs.chatFontSize;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pinned, setPinned] = useState(true);

  // Stream frames only grow `streamingText`: the row pipeline reruns on its real inputs.
  const {
    rows: visible,
    redirect,
    live,
    liveSteps
  } = useMemo(() => buildTimelineRows(messages, liveTurn), [messages, liveTurn]);
  const redirectRef = useRef(redirect);
  redirectRef.current = redirect;
  const resolveAnchor = useCallback((id: string) => redirectRef.current.get(id) ?? id, []);
  const { outlineEntries, frameRef, showOutline } = useOutlineFit(outline);
  // The committed answer is held back while its stream is still revealing.
  const hold = useSettledAnswerHold(visible);
  const pendingJump = useRef<{ id: string; pages: number } | null>(null);

  const scrollToAnchor = useCallback(
    (anchorId: string): boolean => {
      const el = containerRef.current?.querySelector(`[id="message-${resolveAnchor(anchorId)}"]`);
      if (!el || typeof el.scrollIntoView !== "function") return Boolean(el);
      const container = containerRef.current;
      const distance = container
        ? el.getBoundingClientRect().top - container.getBoundingClientRect().top
        : 0;
      el.scrollIntoView({
        block: "start",
        behavior: jumpScrollBehavior(distance, container?.clientHeight ?? 0, prefersReducedMotion())
      });
      return true;
    },
    [resolveAnchor]
  );

  const jumpToAnchor = (anchorId: string): void => {
    setPinned(false);
    if (scrollToAnchor(anchorId)) {
      pendingJump.current = null;
      return;
    }
    // Older than the loaded window: show the oldest row and page backwards.
    if (containerRef.current) containerRef.current.scrollTop = 0;
    pendingJump.current = null;
    if (olderAvailable && onLoadOlder) {
      pendingJump.current = { id: anchorId, pages: 1 };
      void onLoadOlder();
    }
  };

  useEffect(() => {
    const pending = pendingJump.current;
    if (!pending) return;
    if (scrollToAnchor(pending.id)) {
      pendingJump.current = null;
    } else if (olderAvailable && onLoadOlder && pending.pages < OUTLINE_JUMP_PAGE_LIMIT) {
      pending.pages += 1;
      void onLoadOlder();
    } else {
      pendingJump.current = null;
    }
  }, [visible.length, olderAvailable, onLoadOlder, scrollToAnchor]);

  const {
    loading: olderLoading,
    loadOlder,
    onScrollTop
  } = useOlderPaging(olderAvailable, onLoadOlder);

  /** Set while a smooth jump-to-latest glides; the pin effect must not snap it. */
  const smoothJumpUntil = useRef(0);

  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  usePrependAnchor(containerRef, visible, pinnedRef);
  const pinToTail = useCallback((): void => {
    const el = containerRef.current;
    if (el && performance.now() > smoothJumpUntil.current) el.scrollTop = bottomScrollTop(el);
  }, []);

  useEffect(() => {
    if (pinned) pinToTail();
  }, [pinned, visible.length, liveTurn, pinToTail]);

  const contentRef = useRef<HTMLDivElement>(null);
  usePinOnResize([containerRef, contentRef], pinned, pinToTail);

  useEffect(() => {
    if (!focusMessageId) return;
    const target = containerRef.current?.querySelector(
      `[id="message-${resolveAnchor(focusMessageId)}"]`
    );
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "center" });
    }
  }, [focusMessageId, resolveAnchor]);

  const showJump = !pinned;
  return (
    <div ref={frameRef} style={{ position: "relative", height: "100%", minHeight: 0 }}>
      <div
        ref={containerRef}
        aria-label={uiText("chat.timeline.transcript")}
        onScroll={(event) => {
          setPinned(isNearBottom(event.currentTarget));
          onScrollTop(event.currentTarget.scrollTop);
        }}
        style={{ height: "100%", overflowY: "auto", padding: "48px 24px 8px", ...TOP_FADE_MASK }}
      >
        <div ref={contentRef} style={windowAxisColumnStyle(typeScale.contentColumnWidth)}>
          <SubAgentRailProvider messages={messages} roster={activeSubAgents ?? NO_ROSTER}>
            {olderAvailable && onLoadOlder ? (
              <LoadEarlierButton mode={mode} loading={olderLoading} onClick={loadOlder} />
            ) : null}
            <MessageRows
              mode={mode}
              messages={hold.rows}
              transcript={messages}
              readAloudAvailable={readAloudAvailable}
              chatFontSize={chatFontSize}
              {...(activeSubAgents ? { activeSubAgents } : {})}
              {...(actions ? { actions } : {})}
            />
            <LiveTurn
              key={sessionId ?? ""}
              mode={mode}
              revealMode={revealMode}
              chatFontSize={chatFontSize}
              {...hold.tail}
              {...(liveSteps && live ? { live } : {})}
            />
          </SubAgentRailProvider>
        </div>
      </div>
      {showOutline && outlineEntries ? (
        <OutlineToc
          mode={mode}
          entries={outlineEntries}
          scrollRef={containerRef}
          resolveAnchor={resolveAnchor}
          rowsKey={visible.length}
          onJump={jumpToAnchor}
        />
      ) : null}
      {showJump ? (
        // Centering lives on a wrapper: `cx-pop-in` owns the button transform.
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 16,
            display: "flex",
            justifyContent: "center",
            pointerEvents: "none"
          }}
        >
          <button
            type="button"
            className="cx-pop-in cx-jump-latest"
            onClick={() => {
              const el = containerRef.current;
              if (el) {
                if (typeof el.scrollTo === "function") {
                  const top = bottomScrollTop(el);
                  const behavior = jumpScrollBehavior(
                    top - el.scrollTop,
                    el.clientHeight,
                    prefersReducedMotion()
                  );
                  if (behavior === "smooth") smoothJumpUntil.current = performance.now() + 700;
                  el.scrollTo({ top, behavior });
                } else {
                  el.scrollTop = bottomScrollTop(el);
                }
              }
              setPinned(true);
            }}
            style={{
              pointerEvents: "auto",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: withAlpha(palette.panelBackground, 0.96),
              border: `1px solid ${withAlpha(palette.accentFill, 0.32)}`,
              borderRadius: radii.pill,
              padding: "6px 14px",
              fontFamily: fontStacks.chrome,
              ...sizeStyle("bodySmall", "semibold"),
              lineHeight: 1.2,
              color: palette.accent,
              boxShadow: elevation("overlay")
            }}
          >
            <span style={{ display: "inline-flex", WebkitTextStroke: "0.4px currentColor" }}>
              <PhosphorGlyph id="arrow-line-down" size={iconSizes.inline} />
            </span>
            {uiText("chat.timeline.jumpToLatest")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
