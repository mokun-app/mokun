/**
 * Anchored popover panel — the Swift `.popover(arrowEdge: .bottom)` look:
 * a panelBackground card with a hairline stroke, soft shadow and an arrow
 * pointing at the anchor. Positioning stays with the caller (the anchor
 * owns the coordinate space); this primitive owns chrome, arrow, entrance
 * motion and outside/Escape dismissal.
 */

import type { CSSProperties, JSX, ReactNode, RefObject } from "react";
import { useLayoutEffect, useRef } from "react";
import { paletteFor, withAlpha, type ThemeMode, elevation, layers } from "../theme/tokens.js";
import { useDismissable } from "../accessibility/use-dismissable.js";
import { animateEntrance } from "./Menu.js";

export const POPOVER_METRICS = {
  radius: 16,
  arrowWidth: 22,
  arrowHeight: 10,
  padding: 12
} as const;

export interface PopoverPanelProps {
  mode: ThemeMode;
  label: string;
  role?: "dialog" | "menu";
  width: number;
  /** Arrow centre from the panel's left edge; omit for no arrow. */
  arrowX?: number | undefined;
  onClose: () => void;
  /** Anchor element — clicks on it toggle instead of dismissing twice. */
  anchorRef?: RefObject<HTMLElement | null> | undefined;
  style?: CSSProperties;
  children: ReactNode;
}

export function PopoverPanel({
  mode,
  label,
  role = "dialog",
  width,
  arrowX,
  onClose,
  anchorRef,
  style,
  children
}: PopoverPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const ref = useRef<HTMLDivElement>(null);
  useDismissable(ref, {
    onEscape: onClose,
    onOutside: onClose,
    ignore: anchorRef,
    dismissOn: ["blur", "resize"]
  });
  useLayoutEffect(() => {
    animateEntrance(ref.current, `${arrowX ?? width / 2}px 0px`, 180);
  }, [arrowX, width]);
  const stroke = withAlpha(palette.borderSoft, mode === "dark" ? 0.95 : 0.85);
  const { arrowWidth, arrowHeight } = POPOVER_METRICS;
  return (
    <div
      ref={ref}
      role={role}
      aria-label={label}
      style={{
        position: "absolute",
        width,
        boxSizing: "border-box",
        padding: POPOVER_METRICS.padding,
        borderRadius: POPOVER_METRICS.radius,
        background: palette.panelBackground,
        border: `1px solid ${stroke}`,
        boxShadow: elevation("popover"),
        color: palette.ink,
        zIndex: layers.popover,
        ...style
      }}
    >
      {arrowX !== undefined ? (
        <svg
          aria-hidden="true"
          width={arrowWidth}
          height={arrowHeight + 1}
          viewBox={`0 0 ${arrowWidth} ${arrowHeight + 1}`}
          style={{
            position: "absolute",
            left: arrowX - arrowWidth / 2,
            top: -arrowHeight,
            overflow: "visible"
          }}
        >
          <path
            d={`M0 ${arrowHeight + 1} C ${arrowWidth * 0.3} ${arrowHeight + 1}, ${arrowWidth * 0.38} 0, ${arrowWidth / 2} 0 C ${arrowWidth * 0.62} 0, ${arrowWidth * 0.7} ${arrowHeight + 1}, ${arrowWidth} ${arrowHeight + 1}`}
            fill={palette.panelBackground}
            stroke={stroke}
            strokeWidth={1}
          />
          <rect
            x={0.5}
            y={arrowHeight}
            width={arrowWidth - 1}
            height={2}
            fill={palette.panelBackground}
          />
        </svg>
      ) : null}
      {children}
    </div>
  );
}
