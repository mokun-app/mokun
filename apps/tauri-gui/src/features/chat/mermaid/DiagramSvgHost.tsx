/**
 * Mounts a sanitized diagram inside a shadow root. Mermaid's `<style>` and the
 * ids it generates (root, arrowhead markers) then belong to that tree alone: a
 * rule that escapes Mermaid's own `#id` prefix cannot restyle the app, and two
 * copies of one diagram (inline and viewer) never share ids in a document.
 * The host carries the pixel size; the SVG fills it.
 */

import type { CSSProperties, JSX } from "react";
import { useLayoutEffect, useRef } from "react";

export interface DiagramSvgHostProps {
  svg: string;
  width: number;
  height: number;
  style?: CSSProperties;
}

export function DiagramSvgHost({ svg, width, height, style }: DiagramSvgHostProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    (host.shadowRoot ?? host.attachShadow({ mode: "open" })).innerHTML = svg;
  }, [svg]);
  return (
    <div
      ref={hostRef}
      data-diagram-svg=""
      style={{ display: "block", flexShrink: 0, ...style, width, height }}
    />
  );
}
