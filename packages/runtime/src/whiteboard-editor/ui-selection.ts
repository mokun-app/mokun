/**
 * The contextual selection bar above the selection: format controls by kind
 * (ui-format.ts), plus arrange, group, lock, reactions, tables, and cards
 * (ui-format-blocks.ts). While text is being typed, only text formatting
 * shows. It only calls Actions, so it matches the keyboard exactly.
 */

import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import { locate } from "./commands.js";
import { holdsText } from "./commands-format.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { selectionRect, unionRect } from "./hit-test.js";
import {
  colorButton,
  connectorControls,
  shapeControls,
  textControls,
  type FormatScope
} from "./ui-format.js";
import {
  alignControls,
  arrangeButton,
  cardControls,
  groupButton,
  lockButton,
  reactButton,
  tableControls
} from "./ui-format-blocks.js";
import { iconButton, separator, type Popovers } from "./ui-kit.js";

type Kind =
  | "text"
  | "sticky"
  | "shape"
  | "line"
  | "stroke"
  | "image"
  | "frame"
  | "connector"
  | "table"
  | "card"
  | "emoji"
  | "page";

function kindsOf(spec: WhiteboardSpec, ids: string[]): Set<Kind> {
  const kinds = new Set<Kind>();
  for (const id of ids) {
    if (spec.frames.some((frame) => frame.id === id)) kinds.add("frame");
    else if ((spec.connectors ?? []).some((connector) => connector.id === id))
      kinds.add("connector");
    else {
      const element = locate(spec, id)?.element;
      if (!element) continue;
      kinds.add(element.kind === "shape" && element.shape === "line" ? "line" : element.kind);
    }
  }
  return kinds;
}

function currentColor(spec: WhiteboardSpec, id: string | undefined): string | undefined {
  if (!id) return undefined;
  const connector = (spec.connectors ?? []).find((item) => item.id === id);
  if (connector) return connector.color;
  const element = locate(spec, id)?.element;
  if (!element) return undefined;
  switch (element.kind) {
    case "text":
    case "sticky":
    case "stroke":
      return element.color;
    case "shape":
      return element.shape === "line" ? element.stroke : element.fill;
    case "card":
      return element.color;
    default:
      return undefined;
  }
}

/** Alignment for the first item, when it holds text. */
function firstAlignControls(scope: FormatScope): HTMLElement[] {
  const first = scope.first;
  if (first && (first.kind === "text" || first.kind === "sticky" || first.kind === "shape")) {
    return [
      alignControls(scope.actions, first.align ?? (first.kind === "text" ? "left" : "center"))
    ];
  }
  return [];
}

/** While typing: text formatting only. */
function textEditControls(scope: FormatScope): HTMLElement[] {
  return [...textControls(scope), ...firstAlignControls(scope)];
}

/** Locked: nothing to format — unlock, react, or comment. */
function lockedControls(actions: Actions, popovers: Popovers): HTMLElement[] {
  return [
    lockButton(actions, true),
    reactButton(actions, popovers),
    iconButton("comment", "Comment", () => actions.commentOnSelection())
  ];
}

/** Only lines selected: their format and path tools. */
function lineControls(scope: FormatScope): HTMLElement[] {
  const controls = [
    ...connectorControls(scope),
    iconButton("shapes", "Insert shape", () => scope.actions.board.insertShapeOnLine())
  ];
  if (scope.connector?.waypoints)
    controls.push(iconButton("curved", "Reset path", () => scope.actions.board.resetPath()));
  controls.push(separator());
  return controls;
}

/** The format controls of the selected kinds: shape, table, card, color and text. */
function kindControls(
  scope: FormatScope,
  kinds: Set<Kind>,
  single: Kind | undefined,
  firstId: string | undefined
): HTMLElement[] {
  const first = scope.first;
  const controls: HTMLElement[] = [];
  if (single === "shape") controls.push(...shapeControls(scope));
  else if (single === "table" && first?.kind === "table")
    controls.push(...tableControls(scope.actions, first.header === true));
  else if (single === "card" && first?.kind === "card")
    controls.push(...cardControls(scope.actions, scope.popovers, first));
  else if (
    [...kinds].some(
      (kind) =>
        kind !== "image" &&
        kind !== "frame" &&
        kind !== "emoji" &&
        kind !== "table" &&
        kind !== "page"
    )
  ) {
    const color = currentColor(scope.spec, firstId);
    controls.push(
      colorButton(scope, "Color", color, (hex) => scope.actions.format({ color: hex }, "color"))
    );
  }
  if (kinds.has("text") || kinds.has("sticky") || kinds.has("shape")) {
    controls.push(separator(), ...textControls(scope), ...firstAlignControls(scope));
  }
  return controls;
}

/** Arrange, group, react, comment, duplicate, paint order and lock. */
function arrangeControls(
  scope: FormatScope,
  kinds: Set<Kind>,
  count: number,
  elements: Array<{ group?: string | undefined }>
): HTMLElement[] {
  const { actions, popovers } = scope;
  const controls: HTMLElement[] = [separator()];
  if (count > 1) {
    controls.push(arrangeButton(actions, popovers, count));
    if (elements.length > 1)
      controls.push(
        groupButton(
          actions,
          elements.some((element) => element.group !== undefined)
        )
      );
  }
  if (elements.length > 0) controls.push(reactButton(actions, popovers));
  controls.push(
    iconButton("comment", "Comment", () => actions.commentOnSelection()),
    iconButton("duplicate", "Duplicate (⌘D)", () => actions.duplicateSelection())
  );
  if (!kinds.has("frame") && !kinds.has("connector")) {
    controls.push(
      iconButton("front", "Bring to front", () => actions.reorder(true)),
      iconButton("back", "Send to back", () => actions.reorder(false))
    );
  }
  controls.push(lockButton(actions, false));
  return controls;
}

export class SelectionBar {
  private readonly bar = h("div", { class: "wb-surface wb-bar wb-edit-only" });
  private signature = "";

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions,
    private readonly popovers: Popovers
  ) {
    this.bar.style.display = "none";
    context.layers.chrome.append(this.bar);
  }

  render(): void {
    const state = this.context.store.state;
    const ids = state.selection;
    const signature = JSON.stringify([
      ids,
      state.tool,
      state.editingId,
      state.readOnly,
      state.presenting,
      state.voting,
      ids.map((id) => {
        const connector = (state.spec.connectors ?? []).find((item) => item.id === id);
        return connector ?? locate(state.spec, id)?.element ?? id;
      })
    ]);
    if (signature === this.signature) {
      this.position();
      return;
    }
    this.signature = signature;
    clear(this.bar);
    // While typing, only text formatting shows — and only for text, stickies, and shapes.
    const editingText =
      state.editingId !== undefined && holdsText(locate(state.spec, state.editingId)?.element);
    if (
      ids.length === 0 ||
      state.tool !== "select" ||
      (state.editingId && !editingText) ||
      state.readOnly ||
      state.presenting !== undefined ||
      state.voting
    ) {
      this.bar.style.display = "none";
      return;
    }
    const spec = state.spec;
    const kinds = kindsOf(spec, ids);
    const scope: FormatScope = {
      actions: this.actions,
      popovers: this.popovers,
      spec,
      first: locate(spec, ids[0] ?? "")?.element,
      connector: (spec.connectors ?? []).find((item) => ids.includes(item.id))
    };
    const onlyConnectors = kinds.size === 1 && kinds.has("connector");
    const elements = ids
      .map((id) => locate(spec, id)?.element)
      .filter((element) => element !== undefined);
    const allLocked =
      ids.length > 0 &&
      ids.every(
        (id) =>
          locate(spec, id)?.element.locked ||
          spec.frames.some((frame) => frame.id === id && frame.locked)
      );
    if (editingText) this.bar.append(...textEditControls(scope));
    else if (allLocked) this.bar.append(...lockedControls(this.actions, this.popovers));
    else if (onlyConnectors) this.bar.append(...lineControls(scope));
    else {
      const single = kinds.size === 1 ? [...kinds][0] : undefined;
      this.bar.append(
        ...kindControls(scope, kinds, single, ids[0]),
        ...arrangeControls(scope, kinds, ids.length, elements)
      );
    }
    if (!editingText && !allLocked)
      this.bar.append(
        iconButton("trash", "Delete (⌫)", () => this.actions.deleteSelection(), { danger: true })
      );
    this.bar.style.display = "flex";
    this.position();
  }

  /** ⌘K: open the link editor of the text bar (when it shows one). */
  openLink(): void {
    this.bar.querySelector<HTMLButtonElement>("[data-link-button]")?.click();
  }

  /** Above the selection, below it when there is no room; inside the canvas. */
  position(): void {
    if (this.bar.style.display === "none") return;
    const state = this.context.store.state;
    const rect = unionRect(
      state.selection
        .map((id) => selectionRect(state.spec, id))
        .filter((item) => item !== undefined)
    );
    if (!rect) return;
    const screen = this.context.screenRect(rect);
    const view = this.context.viewportRect();
    const width = this.bar.offsetWidth;
    const height = this.bar.offsetHeight;
    let left = screen.x + screen.width / 2 - width / 2;
    // Clear of the connector dots that sit 18 px outside a single selected item.
    const gap =
      state.selection.length === 1 &&
      !(state.spec.connectors ?? []).some((item) => item.id === state.selection[0])
        ? 36
        : 16;
    let top = screen.y - height - gap;
    if (top < 64) top = screen.y + screen.height + gap;
    left = Math.max(70, Math.min(view.width - width - 12, left));
    top = Math.max(8, Math.min(view.height - height - 70, top));
    this.bar.style.left = `${left}px`;
    this.bar.style.top = `${top}px`;
  }
}
