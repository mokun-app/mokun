/**
 * Whiteboard renderer.
 *
 * The ONLY emitter for a whiteboard. Frames and elements are absolutely
 * positioned from their `box`; strokes are one <path> per stroke; every
 * element carries `data-mokun-id`. The tool pill, handles, and format bar are
 * editor overlays and never appear in the saved file.
 */

import { escapeXml } from "../utils/xml-lite.js";
import { frameChrome, WHITEBOARD_FONT_STACK } from "./whiteboard-design.js";
import { connectorLabelPoint, connectorLayout } from "./whiteboard-connector-route.js";
import { boardBounds } from "./whiteboard-bounds.js";
import type { RectLookup } from "./whiteboard-geometry.js";
import { visibleOwners } from "./whiteboard-owners.js";
import { WHITEBOARD_PAGE_HEADER_PX } from "./whiteboard-page-ref.js";
import { boxStyle, renderElement, round, tweakById } from "./whiteboard-render-elements.js";
import { type WhiteboardFrame, type WhiteboardSpec } from "./whiteboard-spec.js";
import { WHITEBOARD_DEFAULT_BOARD_COLOR, normalizeWhiteboardColor } from "./whiteboard-colors.js";

/** First color tweak bound to the frame paints its background. Shared id → one color. */
function frameBackground(spec: WhiteboardSpec, frame: WhiteboardFrame): string {
  for (const id of frame.tweakIds) {
    const tweak = tweakById(spec, id);
    if (tweak?.kind === "color" && typeof tweak.value === "string") return tweak.value;
  }
  return "#ffffff";
}

function renderFrame(spec: WhiteboardSpec, frame: WhiteboardFrame): string {
  if (frame.hidden) return "";
  // Strokes carry BOARD-space points; they are emitted at the board level
  // below so their coordinates are not offset by the frame origin. The frame
  // div holds the frame-relative elements plus its name chip.
  const elements = frame.elements
    .filter((element) => element.kind !== "stroke")
    .map((element) => renderElement(spec, frame, element))
    .filter(Boolean)
    .join("");
  const chrome = frameChrome({
    ...(spec.board.radius !== undefined ? { boardRadius: spec.board.radius } : {}),
    ...(spec.board.shadow ? { boardShadow: spec.board.shadow } : {}),
    ...(frame.radius !== undefined ? { radius: frame.radius } : {}),
    ...(frame.shadow ? { shadow: frame.shadow } : {})
  });
  return (
    `<div data-mokun-frame="${escapeXml(frame.id)}" style="position:absolute;${boxStyle(
      frame.box
    )};background:${frameBackground(spec, frame)};border-radius:${chrome.radius}px;box-shadow:${chrome.shadow};">` +
    `<div data-mokun-frame-label>${escapeXml(frame.name)}</div>` +
    elements +
    "</div>"
  );
}

/** Free board items (not strokes): board coordinates, painted above every frame. */
function renderFreeElements(spec: WhiteboardSpec): string {
  return (spec.elements ?? [])
    .filter((element) => element.kind !== "stroke")
    .map((element) => renderElement(spec, undefined, element))
    .join("");
}

/** Board-level stroke SVGs (framed and free): points are already in board pixels. */
function renderBoardStrokes(spec: WhiteboardSpec): string {
  return visibleOwners(spec)
    .flatMap((owner) =>
      owner.elements
        .filter((element) => element.kind === "stroke")
        .map((element) => renderElement(spec, undefined, element))
    )
    .filter(Boolean)
    .join("");
}

/**
 * One board-level SVG: arrows/lines between element (or frame) boxes. Paths
 * and arrowheads come from the shared router, so the saved file, the export,
 * and the live editor draw the same connector.
 */
export function renderConnectorsMarkup(spec: WhiteboardSpec, rectOf?: RectLookup): string {
  const parts: string[] = [];
  for (const connector of spec.connectors ?? []) {
    const layout = connectorLayout(spec, connector, rectOf);
    if (!layout) continue;
    const id = escapeXml(connector.id);
    const width = connector.width ?? 2;
    const dash = connector.dash
      ? ` stroke-dasharray="${round(width * 3)} ${round(width * 2.5)}"`
      : "";
    parts.push(
      `<g data-mokun-connector="${id}">` +
        `<path d="${layout.d}" stroke="transparent" stroke-width="${Math.max(14, width + 10)}" fill="none" pointer-events="stroke"/>` +
        `<path d="${layout.d}" stroke="${connector.color}" stroke-width="${width}" fill="none" stroke-linecap="round" stroke-linejoin="round"${dash} pointer-events="none"/>` +
        layout.heads
          .map(
            (head) =>
              `<path d="${head}" fill="${connector.color}" stroke="${connector.color}" stroke-width="1" stroke-linejoin="round" pointer-events="none"/>`
          )
          .join("") +
        (connector.labels ?? [])
          .map((label, index) => {
            const at = connectorLabelPoint(layout, label.at);
            return `<text x="${round(at.x)}" y="${round(at.y)}" text-anchor="middle" dominant-baseline="central" data-mokun-connector-label="${index}">${escapeXml(label.text)}</text>`;
          })
          .join("") +
        "</g>"
    );
  }
  if (parts.length === 0) return "";
  return (
    `<svg data-mokun-connectors style="position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;">` +
    `${parts.join("")}</svg>`
  );
}

/**
 * Board contents (frames, free items, strokes, connectors) without the page around them —
 * the static file and the live editor render the same markup.
 */
export function renderBoardMarkup(spec: WhiteboardSpec): string {
  return [
    spec.frames
      .map((frame) => renderFrame(spec, frame))
      .filter(Boolean)
      .join("\n"),
    renderFreeElements(spec),
    renderBoardStrokes(spec),
    renderConnectorsMarkup(spec)
  ]
    .filter(Boolean)
    .join("\n");
}

/** Styles for board contents; shared by the static page and the editor. */
export const WHITEBOARD_BOARD_CSS = `
  [data-mokun-board]{position:relative;}
  [data-mokun-frame]{overflow:visible;}
  [data-mokun-frame-label]{
    position:absolute;left:12px;top:-24px;z-index:2;pointer-events:none;white-space:nowrap;
    padding:2px 9px;border-radius:999px;
    font:600 11px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    letter-spacing:.01em;color:#5c4636;
    background:rgba(255,252,247,.94);
    border:1px solid rgba(90,62,40,.16);
    box-shadow:0 1px 2px rgba(40,24,12,.08);
  }
  [data-mokun-kind="text"]{overflow-wrap:break-word;}
  [data-mokun-kind="text"] a,[data-mokun-kind="sticky"] a{color:inherit;text-decoration-thickness:1px;text-underline-offset:2px;}
  [data-mokun-kind="text"] ul,[data-mokun-kind="text"] ol,[data-mokun-kind="sticky"] ul,[data-mokun-kind="sticky"] ol{margin:.25em 0;padding-left:1.15em;text-align:left;}
  [data-mokun-kind="text"] li{margin:.12em 0;}
  [data-mokun-kind="sticky"]{
    box-sizing:border-box;padding:16px;border-radius:6px;color:#2b2622;
    font-family:${WHITEBOARD_FONT_STACK.sans};line-height:1.35;
    display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden;
    box-shadow:0 1px 2px rgba(40,24,12,.10),0 10px 22px -12px rgba(40,24,12,.45);
  }
  [data-mokun-sticky-text]{max-width:100%;overflow-wrap:break-word;white-space:pre-wrap;}
  [data-mokun-shape-text]{
    position:absolute;display:flex;align-items:center;justify-content:center;text-align:center;overflow:hidden;
    font-family:${WHITEBOARD_FONT_STACK.sans};line-height:1.3;
  }
  [data-mokun-shape-text] > div{max-width:100%;overflow-wrap:break-word;white-space:pre-wrap;}
  [data-mokun-shape-text] ul,[data-mokun-shape-text] ol{margin:.25em 0;padding-left:1.15em;text-align:left;}
  [data-mokun-kind="shape"] a{color:inherit;}
  [data-mokun-kind="image"]{object-fit:contain;border-radius:6px;user-select:none;-webkit-user-drag:none;}
  [data-mokun-kind="table"]{background:#fff;border-radius:6px;overflow:hidden;box-shadow:0 0 0 1px rgba(60,40,20,.16);}
  [data-mokun-table]{width:100%;height:100%;border-collapse:collapse;table-layout:fixed;font-family:${WHITEBOARD_FONT_STACK.sans};color:#2b2622;}
  [data-mokun-table] td,[data-mokun-table] th{border:1px solid rgba(60,40,20,.16);padding:6px 9px;vertical-align:top;text-align:left;
    overflow:hidden;overflow-wrap:break-word;line-height:1.35;}
  [data-mokun-table] th{background:#f3eee7;font-weight:650;}
  [data-mokun-table] tr:first-child > *{border-top:0;}
  [data-mokun-table] tr > :first-child{border-left:0;}
  [data-mokun-table] tr > :last-child{border-right:0;}
  [data-mokun-table] tr:last-child > *{border-bottom:0;}
  [data-mokun-kind="card"]{
    box-sizing:border-box;display:flex;flex-direction:column;gap:6px;padding:12px 14px 12px 17px;border-radius:10px;background:#fff;
    border-left:5px solid var(--card);font-family:${WHITEBOARD_FONT_STACK.sans};color:#1f1a16;overflow:hidden;
    box-shadow:0 1px 2px rgba(40,24,12,.10),0 6px 16px -10px rgba(40,24,12,.35);
  }
  [data-mokun-card-title]{font-weight:650;font-size:15px;line-height:1.3;overflow-wrap:break-word;}
  [data-mokun-card-text]{font-size:12.5px;line-height:1.4;color:#6a5e53;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;white-space:pre-wrap;}
  [data-mokun-card-meta]{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;}
  [data-mokun-card-due]{padding:2px 8px;border-radius:999px;background:#f3eee7;color:#5a4d42;font-weight:600;}
  [data-mokun-card-assignee]{margin-left:auto;width:24px;height:24px;border-radius:12px;background:var(--card);color:#fff;
    display:flex;align-items:center;justify-content:center;font-weight:700;font-size:10.5px;}
  [data-mokun-kind="emoji"]{text-align:center;user-select:none;font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif;}
  [data-mokun-kind="page"]{
    box-sizing:border-box;display:flex;flex-direction:column;overflow:hidden;border-radius:8px;background:#fff;
    box-shadow:0 0 0 1px rgba(60,40,20,.16),0 6px 16px -10px rgba(40,24,12,.35);font-family:${WHITEBOARD_FONT_STACK.sans};
  }
  [data-mokun-page-head]{
    flex:none;height:${WHITEBOARD_PAGE_HEADER_PX}px;display:flex;align-items:center;justify-content:space-between;gap:8px;
    padding:0 10px;font-size:12px;font-weight:600;color:#3d342c;background:#f3eee7;
  }
  [data-mokun-page-title]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  [data-mokun-page-device]{flex:none;font-weight:500;color:#8a7d70;}
  [data-mokun-page-pic]{
    flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#ebe7e0 var(--page-pic,none) center top/cover no-repeat;
  }
  [data-mokun-missing] [data-mokun-page-pic]{background:repeating-linear-gradient(135deg,#f6f2ec 0 10px,#ece6dd 10px 20px);}
  [data-mokun-page-note]{font-size:12px;font-weight:600;color:#8a7d70;}
  [data-mokun-connector-label]{
    font:500 12px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;fill:#3d342c;
    paint-order:stroke;stroke:#fffdf9;stroke-width:6px;stroke-linejoin:round;
  }
`;

export interface RenderedWhiteboard {
  html: string;
  spec: WhiteboardSpec;
}

export interface WhiteboardHtmlOptions {
  /** Extra markup at the end of <head> (the embedded spec + editor). */
  head?: string;
  /** Extra markup at the end of <body>. */
  bodyEnd?: string;
}

/**
 * Pure render: spec in, HTML out. `notes` stay out of the page (they are
 * working annotations), hidden frames are omitted, and the board color comes
 * from the spec so the placed layout survives outside the editor. The page
 * reads without JavaScript; the standalone editor (when embedded) hydrates it.
 */
export function renderWhiteboardHtml(
  input: WhiteboardSpec | { spec: WhiteboardSpec },
  options: WhiteboardHtmlOptions = {}
): RenderedWhiteboard {
  const spec = "spec" in input ? input.spec : input;
  const boardColor = normalizeWhiteboardColor(spec.board?.color, WHITEBOARD_DEFAULT_BOARD_COLOR);
  const bounds = boardBounds(spec);
  const width = Math.max(800, (bounds ? bounds.x + bounds.width : 0) + 40);
  const height = Math.max(400, (bounds ? bounds.y + bounds.height : 0) + 40);
  const title = escapeXml(spec.title);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  html,body{margin:0;padding:0;}
  body{
    background:${boardColor};
    font-family:${WHITEBOARD_FONT_STACK.sans};
    color:#1c140f;
    -webkit-font-smoothing:antialiased;
  }
  [data-mokun-board]{width:${width}px;height:${height}px;}
  ${WHITEBOARD_BOARD_CSS}
</style>
${options.head ?? ""}
</head>
<body>
<div data-mokun-board>
${renderBoardMarkup(spec)}
</div>
${options.bodyEnd ?? ""}
</body>
</html>
`;
  return { html, spec };
}
