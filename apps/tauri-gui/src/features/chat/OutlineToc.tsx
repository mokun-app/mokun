/**
 * Floating table of contents over the transcript's trailing edge (runtime
 * `conversationOutline`): a stack of short dashes, one per entry. A lens
 * makes the dashes around a focus longer and darker, falling off smoothly
 * (`outlineDashWidth`, Mac `ConversationOutlinePolicy.dashWidth`): while
 * reading the focus is the current entry (scroll-spy against a probe line,
 * `currentOutlineIndex`), so scrolling grows and shrinks dashes instead of
 * moving an indicator; under the pointer the focus follows it continuously,
 * like the Dock's magnification, and one preview card beside the strip
 * glides to the entry under it. A click jumps to the entry's anchor and stays
 * the focused entry until the reader scrolls away
 * (`outlineSelectionAfterScroll`). Every transition is a `motion` role
 * (reduced motion zeroes them globally).
 */

import { useEffect, useRef, useState, type JSX, type RefObject } from "react";
import {
  OUTLINE_DASH,
  currentOutlineIndex,
  outlineDashFor,
  outlineDashLayout,
  OUTLINE_LENS_LINGER_MS,
  outlineDashOffset,
  outlineDashTone,
  outlineDashWidth,
  outlineFocusAt,
  outlineSelectionAfterScroll,
  type OutlineEntryView,
  type OutlineSelection
} from "../../domain/conversation-outline.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  motion,
  elevation,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/** Padding around the dash stack (the first dash sits below it). */
const STRIP_PADDING = 8;
const CARD_GAP = 10;
const CARD_WIDTH = 300;

export interface OutlineTocProps {
  mode: ThemeMode;
  entries: OutlineEntryView[];
  /** The transcript scroll container (anchors are `#message-<id>` inside it). */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Maps a suppressed anchor to the visible row carrying it. */
  resolveAnchor: (id: string) => string;
  /** Re-measure trigger (rows changed). */
  rowsKey: number;
  onJump: (anchorMessageId: string) => void;
}

function measure(
  scroller: HTMLDivElement,
  entries: OutlineEntryView[],
  resolveAnchor: (id: string) => string
): { current: number; height: number } {
  const box = scroller.getBoundingClientRect();
  const tops = entries.map((entry) => {
    const el = scroller.querySelector(`[id="message-${resolveAnchor(entry.anchorMessageId)}"]`);
    return el ? el.getBoundingClientRect().top - box.top : null;
  });
  const distanceFromBottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
  return {
    current: currentOutlineIndex(tops, scroller.clientHeight, distanceFromBottom),
    height: scroller.clientHeight
  };
}

export function OutlineToc({
  mode,
  entries,
  scrollRef,
  resolveAnchor,
  rowsKey,
  onJump
}: OutlineTocProps): JSX.Element {
  const palette = paletteFor(mode);
  const [state, setState] = useState({ current: -1, height: 0 });
  const [selection, setSelection] = useState<OutlineSelection | null>(null);
  /** Fractional slot under the pointer (or the keyboard-focused dash); null elsewhere. */
  const [pointerFocus, setPointerFocus] = useState<number | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  /** The lens is up for reading: while the transcript scrolls and a moment after. */
  const [lensAwake, setLensAwake] = useState(false);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let frame = 0;
    let linger: ReturnType<typeof setTimeout> | undefined;
    // Only the reader's own scrolling wakes the lens — not follow-the-stream
    // or a jump: a scroll counts when wheel, touch, pointer or key came first.
    let lastInput = 0;
    const input = (): void => {
      lastInput = Date.now();
    };
    const scrolled = (): void => {
      if (Date.now() - lastInput < OUTLINE_LENS_LINGER_MS) {
        setLensAwake(true);
        clearTimeout(linger);
        linger = setTimeout(() => setLensAwake(false), OUTLINE_LENS_LINGER_MS);
      }
      update();
    };
    const inputs = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const name of inputs) scroller.addEventListener(name, input, { passive: true });
    const update = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = measure(scroller, entries, resolveAnchor);
        setState((prev) =>
          prev.current === next.current && prev.height === next.height ? prev : next
        );
      });
    };
    update();
    scroller.addEventListener("scroll", scrolled, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(linger);
      scroller.removeEventListener("scroll", scrolled);
      for (const name of inputs) scroller.removeEventListener(name, input);
      observer?.disconnect();
    };
  }, [scrollRef, entries, resolveAnchor, rowsKey]);

  useEffect(() => {
    setSelection((prev) => outlineSelectionAfterScroll(prev, state.current, Date.now()));
  }, [state.current]);

  const current = selection && selection.index < entries.length ? selection.index : state.current;
  const layout = outlineDashLayout(
    entries.length,
    Math.max(40, state.height * OUTLINE_DASH.maxHeightRatio)
  );
  const currentDash = outlineDashFor(layout.indices, current);
  const currentSlot = layout.indices.indexOf(currentDash);
  // At rest: small even dashes, the current one darker. The lens rises only
  // while reading moves (scrolling) or under the pointer.
  const focus = pointerFocus ?? (lensAwake && currentSlot >= 0 ? currentSlot : null);
  const previewSlot = pointerFocus === null ? -1 : Math.round(pointerFocus);
  const previewEntry = previewSlot >= 0 ? entries[layout.indices[previewSlot] ?? -1] : undefined;
  // The pointer drives the lens with the quick ease (tracks without lag);
  // reading moves it with the standard ease.
  const lensMotion = pointerFocus === null ? motion.standard : motion.quick;

  const jump = (index: number): void => {
    const entry = entries[index];
    if (!entry) return;
    setSelection({ index, at: Date.now() });
    onJump(entry.anchorMessageId);
  };
  const focusAt = (clientY: number): number | null => {
    const stack = stackRef.current;
    if (!stack) return null;
    return outlineFocusAt(
      clientY - stack.getBoundingClientRect().top - STRIP_PADDING,
      layout.gap,
      layout.indices.length
    );
  };

  return (
    <nav
      aria-label={uiText("chat.outline.toc")}
      data-outline-toc=""
      onMouseLeave={() => setPointerFocus(null)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setPointerFocus(null);
      }}
      style={{
        position: "absolute",
        insetInlineEnd: 14,
        top: "50%",
        transform: "translateY(-50%)",
        zIndex: layers.content
      }}
    >
      <div
        ref={stackRef}
        onMouseMove={(event) => setPointerFocus(focusAt(event.clientY))}
        onClick={(event) => {
          const slot = focusAt(event.clientY);
          const index = slot === null ? undefined : layout.indices[Math.round(slot)];
          if (index !== undefined) jump(index);
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: layout.gap,
          width: OUTLINE_DASH.peakWidth,
          padding: STRIP_PADDING,
          cursor: "default"
        }}
      >
        {layout.indices.map((index, slot) => {
          const entry = entries[index];
          if (!entry) return null;
          const chapter = entry.kind === "chapter";
          return (
            <button
              key={entry.anchorMessageId}
              type="button"
              // One tab stop; arrows move along the strip.
              tabIndex={index === (currentDash >= 0 ? currentDash : layout.indices[0]) ? 0 : -1}
              aria-label={entry.title}
              aria-current={index === currentDash ? "location" : undefined}
              onFocus={() => setPointerFocus(slot)}
              onClick={(event) => {
                // Keyboard activation has no pointer position: jump by the dash itself.
                event.stopPropagation();
                jump(index);
              }}
              onKeyDown={(event) => {
                const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                if (step === 0) return;
                event.preventDefault();
                const sibling = event.currentTarget.parentElement?.children[slot + step];
                if (sibling instanceof HTMLElement) sibling.focus();
              }}
              style={{
                display: "block",
                padding: 0,
                background: "none",
                border: "none",
                height: OUTLINE_DASH.height
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: "block",
                  width: outlineDashWidth(slot, focus, chapter),
                  height: OUTLINE_DASH.height,
                  borderRadius: radii.pill,
                  background: `color-mix(in srgb, ${palette.ink} ${Math.round(
                    outlineDashTone(slot, focus, currentSlot) * 100
                  )}%, ${palette.border})`,
                  transition: `width ${lensMotion}, background-color ${lensMotion}`
                }}
              />
            </button>
          );
        })}
      </div>
      {previewEntry ? (
        <div
          aria-hidden="true"
          data-outline-preview=""
          style={{
            position: "absolute",
            insetInlineEnd: `calc(100% + ${CARD_GAP}px)`,
            top: 0,
            width: CARD_WIDTH,
            boxSizing: "border-box",
            padding: "12px 16px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            pointerEvents: "none",
            borderRadius: radii.card,
            background: palette.panelBackground,
            border: `1px solid ${withAlpha(palette.borderSoft, mode === "dark" ? 0.95 : 0.85)}`,
            boxShadow: elevation("popover"),
            // The card's center sits on the hovered dash and glides between dashes.
            transform: `translateY(calc(${
              STRIP_PADDING + outlineDashOffset(previewSlot, layout.gap) + OUTLINE_DASH.height / 2
            }px - 50%))`,
            transition: `transform ${motion.quick}`
          }}
        >
          <span
            style={{
              ...sizeStyle("body", "semibold"),
              color: palette.ink,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {previewEntry.title}
          </span>
          {previewEntry.summary ? (
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkSecondary,
                lineHeight: 1.45,
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden"
              }}
            >
              {previewEntry.summary}
            </span>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
}
