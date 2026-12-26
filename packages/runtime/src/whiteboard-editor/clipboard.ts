/**
 * Copy / cut / paste and drag & drop. Board items travel as JSON hidden in the
 * HTML flavor (other apps just see the text); pasted pictures become image
 * elements, pasted text becomes a sticky, dropped board files import. Pasted
 * items land in the frame under them, else free on the board.
 */

import { elementBoardRect } from "../whiteboard/whiteboard-geometry.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardConnector,
  type WhiteboardElement,
  type WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { contentText } from "../whiteboard/whiteboard-shorthand.js";
import { truncate } from "../utils/text-utils.js";
import type { Actions } from "./actions.js";
import { editorSession, finalize, locate, ownerAt } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { selectionUnits } from "./commands-arrange.js";
import { cloneConnectors, connectorsAmong } from "./commands-connectors.js";
import type { EditorContext } from "./context.js";
import { copyElement } from "./element-copy.js";
import type { Point } from "./hit-test.js";
import { loadImageFile } from "./images.js";
import { isTypingTarget } from "./keyboard.js";
import type { PointerController } from "./pointer.js";

interface ClipItem {
  element: WhiteboardElement;
  /** Board rect at copy time. */
  x: number;
  y: number;
}

/** What travels on the clipboard: items plus the lines among them. */
export interface Clip {
  items: ClipItem[];
  connectors: WhiteboardConnector[];
}

const MARKER = "data-mokun-board-clip";

export class Clipboard {
  private memory: Clip = { items: [], connectors: [] };

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions,
    private readonly pointer: PointerController,
    private readonly importFile: (file: File) => Promise<void>
  ) {
    const root = context.layers.root;
    root.addEventListener("copy", (event) => this.onCopy(event, false));
    root.addEventListener("cut", (event) => this.onCopy(event, true));
    root.addEventListener("paste", (event) => void this.onPaste(event));
    const viewport = context.layers.viewport;
    viewport.addEventListener("dragover", (event) => {
      if (event.dataTransfer?.types.includes("Files")) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    });
    viewport.addEventListener("drop", (event) => void this.onDrop(event));
  }

  private selectedClip(): Clip {
    return clipOf(this.context.store.state.spec, this.context.store.state.selection);
  }

  copy(): void {
    this.memory = this.selectedClip();
  }

  /** Copy, then delete through the one delete path (branches, locks, mind-map relayout). */
  cut(): void {
    this.copy();
    this.actions.deleteSelection();
  }

  private onCopy(event: ClipboardEvent, cut: boolean): void {
    if (isTypingTarget(event) || this.context.store.state.selection.length === 0) return;
    const clip = this.selectedClip();
    const items = clip.items;
    if (items.length === 0 && clip.connectors.length === 0) return;
    this.memory = clip;
    const text = items
      .map((item) => ("content" in item.element ? contentText(item.element.content) : ""))
      .filter(Boolean)
      .join("\n\n");
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify(clip))));
    event.clipboardData?.setData("text/plain", text);
    event.clipboardData?.setData(
      "text/html",
      `<div ${MARKER}="${payload}">${escapeText(text)}</div>`
    );
    event.preventDefault();
    if (cut) this.actions.deleteSelection();
  }

  private target(): Point {
    const last = this.pointer.lastBoardPoint;
    if (last) return last;
    const rect = this.context.viewportRect();
    return this.context.boardPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }

  private async onPaste(event: ClipboardEvent): Promise<void> {
    if (isTypingTarget(event) || this.context.store.state.readOnly) return;
    const data = event.clipboardData;
    if (!data) return;
    event.preventDefault();
    const html = data.getData("text/html");
    const clip = decodeClip(html);
    if (clip) {
      this.pasteClip(clip);
      return;
    }
    const files = [...data.files].filter((file) => file.type.startsWith("image/"));
    if (files.length > 0) {
      for (const [index, file] of files.entries())
        await this.placeImage(file, offset(this.target(), index * 32));
      return;
    }
    const text = data.getData("text/plain").trim();
    if (text) this.placeSticky(text, this.target());
  }

  pasteFromMemory(): void {
    if (this.memory.items.length > 0 || this.memory.connectors.length > 0)
      this.pasteClip(this.memory);
  }

  private pasteClip(clip: Clip): void {
    const pasted = pasteClipAt(this.context.store.state.spec, clip, this.target());
    if (pasted) this.actions.commit(pasted.spec, { selection: pasted.ids });
  }

  private placeSticky(text: string, at: Point): void {
    const result = insertItem(this.context.store.state.spec, {
      kind: "sticky",
      at: { x: at.x - 100, y: at.y - 100 },
      text: truncate(text, WHITEBOARD_LIMITS.textChars, ""),
      color: this.context.store.state.stickyColor
    });
    this.actions.commit(result.spec, { selection: [result.id] });
    if (text.length > WHITEBOARD_LIMITS.textChars)
      this.context.store.toast(`✂ ${WHITEBOARD_LIMITS.textChars}/${text.length}`);
  }

  private async placeImage(file: File, at: Point): Promise<void> {
    const image = await loadImageFile(file);
    if (!image) {
      this.context.store.toast("This picture could not be read");
      return;
    }
    const result = insertItem(this.context.store.state.spec, {
      kind: "image",
      at: { x: at.x - image.width / 2, y: at.y - image.height / 2 },
      size: { width: image.width, height: image.height },
      src: image.src,
      alt: file.name
    });
    this.actions.commit(result.spec, { selection: [result.id] });
  }

  private async onDrop(event: DragEvent): Promise<void> {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    event.preventDefault();
    const at = this.context.boardPoint(event.clientX, event.clientY);
    for (const [index, file] of files.entries()) {
      if (file.type.startsWith("image/")) await this.placeImage(file, offset(at, index * 32));
      else if (/\.(json|html?)$/i.test(file.name)) await this.importFile(file);
    }
  }
}

/**
 * The clip for a selection: its units (a group, a mind node's branch — what
 * a delete of the same selection removes) and the lines among them.
 */
export function clipOf(spec: WhiteboardSpec, selection: ReadonlyArray<string>): Clip {
  const units = selectionUnits(spec, selection, { branches: true });
  const items = units.flatMap((id) => {
    const found = locate(spec, id);
    if (!found) return [];
    const rect = elementBoardRect(found.owner, found.element);
    return [{ element: structuredClone(found.element), x: rect.x, y: rect.y }];
  });
  const copied = new Set(items.map((item) => item.element.id));
  const connectors = connectorsAmong(spec, units).filter((connector) =>
    [connector.from, connector.to].every((end) => end === undefined || copied.has(end))
  );
  return { items, connectors: structuredClone(connectors) };
}

/**
 * Place a clip with its top-left at `at`: copies follow the copy rule
 * (`copyElement`), land in the frame under them, else free on the board.
 * Undefined for an empty clip; `ids` are the new items and lines (to select).
 */
export function pasteClipAt(
  input: WhiteboardSpec,
  { items, connectors }: Clip,
  at: Point
): { spec: WhiteboardSpec; ids: string[] } | undefined {
  if (items.length === 0 && connectors.length === 0) return undefined;
  const anchors = [
    ...items,
    ...connectors.flatMap((connector) =>
      [connector.fromPoint, connector.toPoint].filter((point) => point !== undefined)
    )
  ];
  const minX = Math.min(...anchors.map((item) => item.x));
  const minY = Math.min(...anchors.map((item) => item.y));
  const idMap = new Map<string, string>();
  const sizeOf = (element: WhiteboardElement) =>
    element.kind === "stroke"
      ? { width: 40, height: 40 }
      : { width: element.box.width, height: element.box.height };
  const session = editorSession(input);
  const ids: string[] = [];
  for (const item of items) {
    const board = { x: at.x + item.x - minX, y: at.y + item.y - minY };
    const size = sizeOf(item.element);
    // Into the frame under it, else free on the board — pasting never invents a frame.
    const frame = ownerAt(session.spec, {
      x: board.x + size.width / 2,
      y: board.y + size.height / 2
    });
    const element = copyElement(item.element, idMap);
    if (element.kind === "stroke") {
      const dx = board.x - item.x;
      const dy = board.y - item.y;
      element.points = element.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    } else {
      element.box = { ...element.box, x: board.x - frame.box.x, y: board.y - frame.box.y };
    }
    frame.elements.push(element);
    ids.push(element.id);
  }
  // Lines among the pasted items follow them; free ends and bends move with the paste.
  const lines = cloneConnectors(connectors, idMap, at.x - minX, at.y - minY).filter((connector) =>
    [connector.from, connector.to].every((end) => end === undefined || ids.includes(end))
  );
  const spec = finalize({
    ...session.spec,
    connectors: [...(session.spec.connectors ?? []), ...lines]
  });
  return { spec, ids: [...ids, ...lines.map((line) => line.id)] };
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function isPoint(value: unknown): value is Point {
  return (
    typeof value === "object" &&
    value !== null &&
    isNumber((value as Point).x) &&
    isNumber((value as Point).y)
  );
}

function isClipItem(value: unknown): value is ClipItem {
  if (typeof value !== "object" || value === null) return false;
  const { element, x, y } = value as Partial<ClipItem>;
  if (!isNumber(x) || !isNumber(y) || typeof element !== "object" || element === null) return false;
  if (typeof element.id !== "string") return false;
  if (element.kind === "stroke") {
    return Array.isArray(element.points) && element.points.every(isPoint);
  }
  const box = (element as { box?: Partial<Record<"x" | "y" | "width" | "height", unknown>> }).box;
  return (
    typeof element.kind === "string" &&
    typeof box === "object" &&
    box !== null &&
    [box.x, box.y, box.width, box.height].every(isNumber)
  );
}

function isClipConnector(value: unknown): value is WhiteboardConnector {
  if (typeof value !== "object" || value === null) return false;
  const { id, fromPoint, toPoint } = value as Partial<WhiteboardConnector>;
  return (
    typeof id === "string" &&
    (fromPoint === undefined || isPoint(fromPoint)) &&
    (toPoint === undefined || isPoint(toPoint))
  );
}

/** Board items hidden in the HTML flavor; null for foreign or damaged clips. */
export function decodeClip(html: string): Clip | null {
  const match = html.match(new RegExp(`${MARKER}="([^"]+)"`));
  if (!match) return null;
  try {
    const data = JSON.parse(decodeURIComponent(escape(atob(match[1]!)))) as Partial<Clip> | null;
    if (!data || !Array.isArray(data.items) || !data.items.every(isClipItem)) return null;
    const connectors = data.connectors ?? [];
    if (!Array.isArray(connectors) || !connectors.every(isClipConnector)) return null;
    return { items: data.items, connectors };
  } catch {
    return null;
  }
}

function offset(point: Point, by: number): Point {
  return { x: point.x + by, y: point.y + by };
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
