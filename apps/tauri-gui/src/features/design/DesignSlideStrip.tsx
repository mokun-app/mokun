/**
 * The slide strip beside a deck page in the Design preview: numbered thumbnails
 * (the title is the tooltip and accessible name), the shown one ringed. A click goes to the slide
 * and ends a multi-selection; Cmd / Ctrl-click toggles a slide into one, Shift-click extends it by
 * a range. A drag (or Alt+↑ / Alt+↓ on a focused slide) reorders it with the direct edit `reorder`
 * on the slides' selectors; dragging one of several selected slides moves them all as one block.
 * A slide without a selector stays put.
 */

import { useEffect, useRef, useState, type JSX, type KeyboardEvent, type MouseEvent } from "react";
import type { DirectEdit } from "@mokun/runtime/design-preview-agent";
import type { DeckSlidePictures } from "../../app/use-design-deck-thumbnails.js";
import { markedUnder, usePointerDrag } from "../../ui/primitives/use-pointer-drag.js";
import { DesignSlideThumb } from "./DesignSlideThumb.js";
import {
  dropPosition,
  isMovableSlide,
  clickSelection,
  dragEdit,
  moveSlide,
  type SlideDropPosition
} from "../../domain/design-deck-slides.js";
import type { DesignDeckSlide } from "../../domain/design-presenter.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  paletteFor,
  radii,
  opacity,
  withAlpha,
  type ThemeMode,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";

/**
 * Width of the strip beside the deck page.
 * @provenance design
 */
export const SLIDE_STRIP_WIDTH = 208;

interface DropMark {
  index: number;
  position: SlideDropPosition;
}

interface SlideStripProps {
  mode: ThemeMode;
  slides: readonly DesignDeckSlide[];
  /** The slide the page shows (zero-based); null while it has not reported. */
  current: number | null;
  onGo: (index: number) => void;
  /** The slides' pictures, asked for as the rows come into view. */
  pictures: DeckSlidePictures;
  /** Writes a reorder; absent: the page cannot be edited now. */
  onReorder?: ((edit: DirectEdit) => void) | undefined;
}

/** Carries a slide's index on its row. */
const SLIDE_ROW = "data-slide-row";

/** The row under the pointer and the half of it the pointer is in. */
function rowUnder(event: PointerEvent): { index: number; position: SlideDropPosition } | null {
  const row = markedUnder(event, SLIDE_ROW);
  if (!row) return null;
  return {
    index: Number(row.value),
    position: dropPosition(event.clientY - row.box.top, row.box.height)
  };
}

/** Drag state and the row's press handlers of the strip; `selected` moves with a dragged member. */
function useSlideDrag(
  slides: readonly DesignDeckSlide[],
  selected: ReadonlySet<number>,
  onReorder: SlideStripProps["onReorder"],
  onMoved: () => void
) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [mark, setMark] = useState<DropMark | null>(null);

  /** The reorder a release here would write, with the row it lands on. */
  const editAt = (from: number, event: PointerEvent) => {
    const row = rowUnder(event);
    const edit = row ? dragEdit(slides, selected, from, row.index, row.position) : null;
    return row && edit ? { row, edit } : null;
  };

  const press = usePointerDrag<number>({
    onStart: setDragging,
    onMove: (from, event) => {
      const row = editAt(from, event)?.row ?? null;
      setMark((prev) =>
        row && prev?.index === row.index && prev.position === row.position ? prev : row
      );
    },
    onDrop: (from, event) => {
      const edit = editAt(from, event)?.edit;
      if (!edit || !onReorder) return;
      onMoved();
      onReorder(edit);
    },
    onEnd: () => {
      setDragging(null);
      setMark(null);
    }
  });

  /** Another selected slide travels with the dragged one. */
  const blockMember = (index: number): boolean =>
    dragging !== null && selected.size > 1 && selected.has(dragging) && selected.has(index);

  return { dragging, mark, blockMember, press };
}

type SlideDrag = ReturnType<typeof useSlideDrag>;

function SlideRow(props: {
  mode: ThemeMode;
  slide: DesignDeckSlide;
  shown: boolean;
  /** Part of the multi-selection. */
  picked: boolean;
  movable: boolean;
  pictures: DeckSlidePictures;
  drag: SlideDrag;
  onClick: (event: MouseEvent<HTMLElement>, index: number) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
}): JSX.Element {
  const { mode, slide, shown, picked, movable, drag } = props;
  const palette = paletteFor(mode);
  const title = slide.title || uiText("designSlides.untitled");
  const mark = drag.mark?.index === slide.index ? drag.mark : null;
  const line = !mark
    ? undefined
    : mark.position === "before"
      ? `inset 0 2px 0 0 ${palette.accent}`
      : `inset 0 -2px 0 0 ${palette.accent}`;
  return (
    <li
      {...{ [SLIDE_ROW]: slide.index }}
      {...(movable ? drag.press(slide.index) : {})}
      style={{
        borderRadius: radii.control,
        opacity:
          drag.dragging !== null && (drag.dragging === slide.index || drag.blockMember(slide.index))
            ? 0.5
            : 1,
        background: picked ? withAlpha(palette.accent, opacity.tint) : undefined,
        boxShadow: line
      }}
    >
      <button
        type="button"
        data-slide-index={slide.index}
        aria-current={shown ? "true" : undefined}
        aria-pressed={picked ? true : undefined}
        aria-label={uiText("designSlides.slide", { number: slide.index + 1, title })}
        aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        title={title}
        onClick={(event) => props.onClick(event, slide.index)}
        onKeyDown={(event) => props.onKeyDown(event, slide.index)}
        style={{
          display: "flex",
          alignItems: "flex-start",
          gap: 6,
          width: "100%",
          boxSizing: "border-box",
          padding: "4px 8px",
          border: 0,
          borderRadius: radii.control,
          textAlign: "start",
          cursor: movable ? "grab" : "default",
          ...sizeStyle("label"),
          background: "transparent"
        }}
      >
        <span
          aria-hidden="true"
          style={{
            minWidth: 18,
            flexShrink: 0,
            textAlign: "end",
            fontVariantNumeric: "tabular-nums",
            lineHeight: 1.2,
            color: shown ? palette.accent : palette.inkMuted,
            fontWeight: shown ? weights.semibold : weights.regular
          }}
        >
          {slide.index + 1}
        </span>
        <span
          style={{
            flex: 1,
            minWidth: 0,
            borderRadius: radii.control,
            boxShadow: shown ? `0 0 0 2px ${palette.accentFill}` : undefined
          }}
        >
          <DesignSlideThumb mode={mode} slide={slide} pictures={props.pictures} />
        </span>
      </button>
    </li>
  );
}

export function DesignSlideStrip(props: SlideStripProps): JSX.Element {
  const { mode, slides, current, onReorder } = props;
  const palette = paletteFor(mode);
  const listRef = useRef<HTMLOListElement | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const drag = useSlideDrag(slides, picked, onReorder, () => setPicked(new Set()));
  // A key move follows the slide: focus and announce it once the listing shows the new order.
  const moved = useRef<number | null>(null);
  const [announced, setAnnounced] = useState("");

  useEffect(() => {
    const at = moved.current;
    if (at === null) return;
    moved.current = null;
    listRef.current?.querySelector<HTMLElement>(`[data-slide-index="${at}"]`)?.focus();
    setAnnounced(uiText("designSlides.movedTo", { position: at + 1 }));
  }, [slides]);

  const onClick = (event: MouseEvent<HTMLElement>, index: number): void => {
    const keys = { toggle: event.metaKey || event.ctrlKey, extend: event.shiftKey };
    setPicked((prev) => clickSelection(prev, index, keys, current));
    if (!keys.toggle && !keys.extend) props.onGo(index);
  };

  const focusSlide = (index: number): void =>
    listRef.current?.querySelector<HTMLElement>(`[data-slide-index="${index}"]`)?.focus();

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
    const direction = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (direction === 0 || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (!event.altKey) {
      focusSlide(index + direction);
      return;
    }
    const edit = onReorder ? moveSlide(slides, index, direction) : null;
    if (!edit || !onReorder) return;
    setPicked(new Set());
    moved.current = index + direction;
    onReorder(edit);
  };

  return (
    <aside
      aria-label={uiText("designSlides.label")}
      style={{
        position: "relative",
        width: SLIDE_STRIP_WIDTH,
        flexShrink: 0,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        borderInlineEnd: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`,
        background: palette.panelBackground
      }}
    >
      <ol
        ref={listRef}
        title={onReorder ? uiText("designSlides.reorderHint") : undefined}
        style={{
          listStyle: "none",
          margin: 0,
          padding: 8,
          display: "grid",
          gap: 2,
          alignContent: "start",
          overflowY: "auto",
          minHeight: 0
        }}
      >
        {slides.map((slide) => (
          <SlideRow
            key={slide.index}
            mode={mode}
            slide={slide}
            shown={slide.index === current}
            picked={picked.has(slide.index)}
            movable={onReorder !== undefined && isMovableSlide(slide)}
            pictures={props.pictures}
            drag={drag}
            onClick={onClick}
            onKeyDown={onKeyDown}
          />
        ))}
      </ol>
      <span role="status" aria-live="polite" style={SR_ONLY}>
        {announced}
      </span>
    </aside>
  );
}

const SR_ONLY = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
} as const;
