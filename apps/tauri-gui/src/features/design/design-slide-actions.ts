/**
 * What the slide strip does beyond a click: the keys of a focused slide, delete
 * and duplicate (from the keys or the row's menu), and where the focus goes once
 * the changed list is in.
 */

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import type { DirectEdit, SlideEdit } from "@mokun/runtime/design-preview-agent";
import { moveSlide, slideChange, slideTargets } from "../../domain/design-deck-slides.js";
import type { DesignDeckSlide } from "../../domain/design-presenter.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SlideActionsInput {
  slides: readonly DesignDeckSlide[];
  picked: ReadonlySet<number>;
  clearPicked: () => void;
  listRef: RefObject<HTMLOListElement | null>;
  onGo: (index: number) => void;
  /** Writes a change of the slides; absent: the page cannot be edited now. */
  onEdit: ((edit: DirectEdit | SlideEdit) => void) | undefined;
}

export interface SlideActions {
  onKeyDown: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  /** Delete or duplicate the slide at `index`, with the selection when it is part of it. */
  change: (action: SlideEdit["action"], index: number) => void;
  /** One place up (-1) or down (+1). */
  move: (index: number, direction: -1 | 1) => void;
  /** What a screen reader is told about the last move. */
  announced: string;
}

const STEPS: Record<string, -1 | 1> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

export function useSlideActions(input: SlideActionsInput): SlideActions {
  const { slides, picked, clearPicked, listRef, onGo, onEdit } = input;
  // A change from the keys follows its slide: focus (and announce a move) once the listing shows it.
  const after = useRef<{ at: number; moved: boolean } | null>(null);
  const [announced, setAnnounced] = useState("");

  const focusSlide = (index: number): void =>
    listRef.current?.querySelector<HTMLElement>(`[data-slide-index="${index}"]`)?.focus();

  useEffect(() => {
    const next = after.current;
    if (next === null) return;
    after.current = null;
    focusSlide(Math.min(next.at, slides.length - 1));
    if (next.moved) setAnnounced(uiText("designSlides.movedTo", { position: next.at + 1 }));
  }, [slides]);

  const move = (index: number, direction: -1 | 1): void => {
    const edit = onEdit ? moveSlide(slides, index, direction) : null;
    if (!edit || !onEdit) return;
    clearPicked();
    after.current = { at: index + direction, moved: true };
    onEdit(edit);
  };

  const change = (action: SlideEdit["action"], index: number): void => {
    const targets = slideTargets(picked, index);
    const edit = onEdit ? slideChange(slides, targets, action) : null;
    if (!edit || !onEdit) return;
    clearPicked();
    const first = Math.min(...targets);
    after.current = {
      at: action === "delete" ? first : Math.max(...targets) + 1,
      moved: false
    };
    onEdit(edit);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, index: number): void => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      change("delete", index);
      return;
    }
    const direction = STEPS[event.key];
    if (direction === undefined) return;
    event.preventDefault();
    if (event.altKey) {
      if (event.key === "ArrowUp" || event.key === "ArrowDown") move(index, direction);
      return;
    }
    const next = index + direction;
    if (!slides.some((slide) => slide.index === next)) return;
    clearPicked();
    focusSlide(next);
    onGo(next);
  };

  return { onKeyDown, change, move, announced };
}
