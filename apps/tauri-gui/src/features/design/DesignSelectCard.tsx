/**
 * The select card of the chat Canvas: after the user picks an element in the preview, one card
 * beside it is the comment form (it asks or notes). It sits over the page
 * next to the element; Escape closes it. The Design tab uses the selection bar instead
 * (`DesignSelectBar`).
 */

import { plainElementLabel } from "../../domain/design-element-name.js";
import { type CSSProperties, type JSX, type KeyboardEvent } from "react";
import { useElementHeight } from "../../ui/primitives/use-element-width.js";
import { menuSurfaceStyle } from "../../ui/primitives/Menu.js";
import { elevation, layers, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import { DesignSelectBody, type DesignSelectBodyProps } from "./DesignSelectBody.js";
import { uiText } from "../../i18n/ui-text.js";

export const SELECT_CARD_WIDTH = 340;

/**
 * The card's height before it is measured (first paint, tests).
 * @provenance design
 */
const SELECT_CARD_FALLBACK_HEIGHT = 300;
/**
 * Space kept between the card and the element it sits next to, and from the viewport edge.
 * @provenance design
 */
const SELECT_CARD_GAP = 8;

export interface SelectCardPlacement {
  rect: { x: number; y: number; width: number; height: number };
  /** The page viewport the rect was measured in. */
  viewport: { width: number; height: number };
  /** Where the frame is drawn in the pane. */
  fitted: { left: number; top: number; width: number; height: number };
}

/**
 * Where the card goes: below the element when it fits, else above; always
 * inside the frame, whatever the card's measured height is (a card taller
 * than the room is capped by the card itself and scrolls).
 */
export function selectCardPosition(input: SelectCardPlacement & { cardHeight: number }): {
  left: number;
  top: number;
} {
  const { rect, viewport, fitted } = input;
  const scale = viewport.width > 0 ? fitted.width / viewport.width : 1;
  const left = fitted.left + rect.x * scale;
  const bottom = fitted.top + (rect.y + rect.height) * scale;
  const top = fitted.top + rect.y * scale;
  const gap = SELECT_CARD_GAP;
  const below = bottom + gap;
  const fitsBelow = below + input.cardHeight <= fitted.top + fitted.height;
  const wanted = fitsBelow ? below : top - gap - input.cardHeight;
  const lowest = fitted.top + fitted.height - gap - input.cardHeight;
  const y = Math.max(fitted.top + gap, Math.min(wanted, lowest));
  const maxLeft = fitted.left + fitted.width - SELECT_CARD_WIDTH - gap;
  return { left: Math.max(fitted.left + gap, Math.min(left, maxLeft)), top: y };
}

export interface DesignSelectCardProps extends Pick<
  DesignSelectBodyProps,
  "mode" | "selection" | "comment" | "askInChat" | "onClose"
> {
  placement: SelectCardPlacement;
}

function selectCardStyle(
  mode: ThemeMode,
  placement: SelectCardPlacement,
  cardHeight: number | null
): CSSProperties {
  return {
    ...menuSurfaceStyle(mode),
    position: "absolute",
    ...selectCardPosition({ ...placement, cardHeight: cardHeight ?? SELECT_CARD_FALLBACK_HEIGHT }),
    width: SELECT_CARD_WIDTH,
    boxSizing: "border-box",
    maxHeight: Math.max(0, placement.fitted.height - 2 * SELECT_CARD_GAP),
    overflowY: "auto",
    padding: 16,
    borderRadius: radii.composer,
    boxShadow: elevation("overlay"),
    zIndex: layers.raised
  };
}

export function DesignSelectCard(props: DesignSelectCardProps): JSX.Element {
  const [cardRef, cardHeight] = useElementHeight<HTMLDivElement>();
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      props.onClose();
    }
  };
  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={uiText("design.select.label", {
        label: plainElementLabel(props.selection.target.anchor.label)
      })}
      onKeyDown={onKeyDown}
      className="cx-fade-in"
      style={selectCardStyle(props.mode, props.placement, cardHeight)}
    >
      <DesignSelectBody
        mode={props.mode}
        selection={props.selection}
        comment={props.comment}
        askInChat={props.askInChat}
        onClose={props.onClose}
      />
    </div>
  );
}
