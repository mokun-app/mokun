/**
 * A vertical scroller that shows it is one: the edge hiding content fades
 * (`edge-fade.ts`) while the scroll bar beside it stays crisp. Content that
 * fits neither scrolls nor fades. Swift twin: `MokunScrollArea`.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { useRef } from "react";
import { useEdgeFade } from "./edge-fade.js";

/** @provenance derived — the scroll bar's width in `globals.css`. */
const SCROLLBAR_WIDTH = 8;

export interface ScrollAreaProps {
  children: ReactNode;
  as?: "div" | "main";
  style?: CSSProperties;
}

export function ScrollArea({ children, as: Tag = "div", style }: ScrollAreaProps): JSX.Element {
  const ref = useRef<HTMLElement | null>(null);
  const { maskImage } = useEdgeFade(ref, "y");
  const mask = maskImage ? `${maskImage}, linear-gradient(black, black)` : undefined;
  const size = `100% 100%, ${SCROLLBAR_WIDTH}px 100%`;
  return (
    <Tag
      ref={(element: HTMLElement | null) => {
        ref.current = element;
      }}
      data-scroll-area=""
      style={{
        minHeight: 0,
        overflowY: "auto",
        ...(mask
          ? {
              maskImage: mask,
              WebkitMaskImage: mask,
              maskSize: size,
              WebkitMaskSize: size,
              maskPosition: "0 0, 100% 0",
              WebkitMaskPosition: "0 0, 100% 0",
              maskRepeat: "no-repeat",
              WebkitMaskRepeat: "no-repeat"
            }
          : {}),
        ...style
      }}
    >
      {children}
    </Tag>
  );
}
