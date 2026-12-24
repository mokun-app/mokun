/**
 * The live board: the renderer's markup (same as the saved file) under a
 * camera transform. Gestures preview by transforming DOM nodes; the spec only
 * changes when a gesture commits.
 */

import { elementBoardRect, type Rect, type RectLookup } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement } from "../whiteboard/whiteboard-owners.js";
import { GRID_SIZE } from "./snap.js";
import { renderBoardMarkup, renderConnectorsMarkup } from "../whiteboard/whiteboard-render.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { Box } from "./commands.js";
import type { EditorContext } from "./context.js";
import type { Camera } from "./state.js";

function escapeSelector(id: string): string {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id.replace(/"/g, '\\"');
}

/**
 * Closest the background dots get on screen.
 * @provenance design
 */
const MIN_DOT_SPACING_PX = 18;

export class BoardView {
  private previewNodes: HTMLElement[] = [];
  private connectorLayer: Element | null = null;

  constructor(private readonly context: EditorContext) {}

  render(spec: WhiteboardSpec): void {
    const { board, viewport } = this.context.layers;
    // Renderer output: every text is escaped and every value normalized.
    board.innerHTML = renderBoardMarkup(spec);
    this.connectorLayer = board.querySelector("[data-mokun-connectors]");
    this.context.pages.paint(board, spec);
    viewport.style.backgroundColor = spec.board.color;
    this.previewNodes = [];
    const editing = this.context.store.state.editingId;
    if (editing) this.setHidden(editing, true);
  }

  applyCamera(camera: Camera): void {
    const { board, viewport } = this.context.layers;
    board.style.transform = `translate3d(${camera.x}px,${camera.y}px,0) scale(${camera.zoom})`;
    // Zoomed out, the dots thin out (every 2nd, 4th, … grid line) instead of turning into a texture.
    let grid = GRID_SIZE * camera.zoom;
    while (grid < MIN_DOT_SPACING_PX) grid *= 2;
    viewport.style.backgroundSize = `${grid}px ${grid}px`;
    viewport.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
  }

  nodes(id: string): HTMLElement[] {
    const board = this.context.layers.board;
    const selector = escapeSelector(id);
    return [
      ...board.querySelectorAll<HTMLElement>(
        `[data-mokun-id="${selector}"],[data-mokun-frame="${selector}"]`
      )
    ];
  }

  /** Hide an item's text under the text field; shapes and stickies keep their outline, paper, and shadow. */
  setHidden(id: string, hidden: boolean): void {
    for (const node of this.nodes(id)) {
      const kind = node.dataset.mokunKind;
      const target =
        kind === "shape"
          ? node.querySelector<HTMLElement>("[data-mokun-shape-text]")
          : kind === "sticky"
            ? node.querySelector<HTMLElement>("[data-mokun-sticky-text]")
            : node;
      if (target) target.style.visibility = hidden ? "hidden" : "";
    }
  }

  /**
   * Drag preview: shift the moving nodes, and re-route connectors against
   * the shifted boxes (and shifted free ends) so arrows stay attached. Both
   * are cheap — the spec is not cloned or re-normalized per frame.
   */
  previewMove(
    ids: string[],
    dx: number,
    dy: number,
    connectors: { rectOf: RectLookup; spec: WhiteboardSpec } | undefined
  ): void {
    this.clearTransforms();
    for (const id of ids) {
      const turn = this.rotationOf(id);
      for (const node of this.nodes(id)) {
        node.style.transform = `translate3d(${dx}px,${dy}px,0)${turn}`;
        this.previewNodes.push(node);
      }
    }
    if (connectors) this.redrawConnectors(connectors.spec, connectors.rectOf);
  }

  /** The element's own turn as a CSS transform suffix ("" when upright). */
  private rotationOf(id: string): string {
    const rotation = findOwnedElement(this.context.store.state.spec, id)?.element.rotation;
    return rotation ? ` rotate(${rotation}deg)` : "";
  }

  /**
   * Scale preview of a multi-selection: every node maps from the group box
   * `from` onto `to` (top-left anchored transform, the node's own turn kept).
   */
  previewScale(
    ids: string[],
    from: Rect,
    to: Rect,
    factor: number,
    connectors: { rectOf: RectLookup; spec: WhiteboardSpec } | undefined
  ): void {
    this.clearTransforms();
    const spec = this.context.store.state.spec;
    for (const id of ids) {
      const found = findOwnedElement(spec, id);
      const frame = spec.frames.find((item) => item.id === id);
      const element = found?.element;
      const rect = frame
        ? frame.box
        : found && element && element.kind !== "stroke"
          ? elementBoardRect(found.owner, element)
          : undefined;
      for (const node of this.nodes(id)) {
        node.style.transformOrigin = "0 0";
        if (!rect) {
          // Board-level stroke SVG: its origin is the board origin.
          node.style.transform = `translate(${to.x - from.x * factor}px,${to.y - from.y * factor}px) scale(${factor})`;
        } else {
          const dx = to.x + (rect.x - from.x) * factor - rect.x;
          const dy = to.y + (rect.y - from.y) * factor - rect.y;
          const turn = element?.rotation
            ? ` translate(${rect.width / 2}px,${rect.height / 2}px) rotate(${element.rotation}deg) translate(${-rect.width / 2}px,${-rect.height / 2}px)`
            : "";
          node.style.transform = `translate(${dx}px,${dy}px) scale(${factor})${turn}`;
        }
        this.previewNodes.push(node);
      }
    }
    if (connectors) this.redrawConnectors(connectors.spec, connectors.rectOf);
  }

  /** Rotation preview of one element. */
  previewRotate(id: string, degrees: number): void {
    for (const node of this.nodes(id)) {
      node.style.transform = degrees ? `rotate(${degrees}deg)` : "";
      if (!this.previewNodes.includes(node)) this.previewNodes.push(node);
    }
  }

  /** Fade strokes the eraser is about to remove. */
  setFaded(id: string, faded: boolean): void {
    for (const node of this.nodes(id)) node.style.opacity = faded ? "0.22" : "";
  }

  /** Resize preview (board box); connectors follow through `rectOf`. */
  previewResize(
    id: string,
    frameOrigin: { x: number; y: number },
    box: Box,
    rectOf: RectLookup | undefined
  ): void {
    for (const node of this.nodes(id)) {
      const isFrame = node.hasAttribute("data-mokun-frame");
      node.style.left = `${isFrame ? box.x : box.x - frameOrigin.x}px`;
      node.style.top = `${isFrame ? box.y : box.y - frameOrigin.y}px`;
      node.style.width = `${box.width}px`;
      node.style.height = `${box.height}px`;
    }
    if (rectOf) this.redrawConnectors(this.context.store.state.spec, rectOf);
  }

  /** Hide one rendered connector (its end is being re-attached). */
  setConnectorHidden(id: string, hidden: boolean): void {
    const node = this.context.layers.board.querySelector<SVGGElement>(
      `[data-mokun-connector="${escapeSelector(id)}"]`
    );
    if (node) node.style.visibility = hidden ? "hidden" : "";
  }

  redrawConnectors(spec: WhiteboardSpec, rectOf?: RectLookup): void {
    const markup = renderConnectorsMarkup(spec, rectOf);
    const template = document.createElement("template");
    template.innerHTML = markup;
    const next = template.content.firstElementChild;
    if (this.connectorLayer) {
      if (next) this.connectorLayer.replaceWith(next);
      else this.connectorLayer.remove();
    } else if (next) {
      this.context.layers.board.append(next);
    }
    this.connectorLayer = next;
  }

  /** Back to the rendered transform (each node's own turn). */
  clearTransforms(): void {
    for (const node of this.previewNodes) {
      const id = node.dataset.mokunId;
      node.style.transformOrigin = "";
      node.style.transform = id ? this.rotationOf(id).trim() : "";
    }
    this.previewNodes = [];
  }
}
