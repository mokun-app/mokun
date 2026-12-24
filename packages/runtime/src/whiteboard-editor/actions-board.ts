/**
 * Board commands beyond basic editing — arrange (align, distribute, group,
 * lock), connector extras (insert shape, reset path, labels), tables, cards,
 * reactions, mind maps, and the pen's modes. Reached as `actions.board`, so
 * the keyboard, menus, and bars call the same code.
 */

import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import {
  alignItems,
  distributeItems,
  groupItems,
  setLocked,
  ungroupItems,
  unlockedIds,
  type AlignMode
} from "./commands-arrange.js";
import {
  addMindChild,
  addMindRoot,
  addMindSibling,
  addTableColumn,
  addTableRow,
  mindParent,
  patchCard,
  react,
  removeTableColumn,
  removeTableRow,
  toggleTableHeader,
  type CardPatch
} from "./commands-blocks.js";
import { insertShapeOnConnector, setWaypoints } from "./commands-connectors.js";
import { setLink } from "./commands-format.js";
import { locate } from "./commands.js";
import type { EditorContext } from "./context.js";
import type { Point } from "./hit-test.js";
import type { PenMode } from "./state.js";

export interface BoardActionHooks {
  commit(spec: WhiteboardSpec, options?: { selection?: string[]; coalesceKey?: string }): void;
  editText(id: string, options?: { isNew?: boolean }): void;
}

export class BoardActions {
  constructor(
    private readonly context: EditorContext,
    private readonly hooks: BoardActionHooks
  ) {}

  private get spec(): WhiteboardSpec {
    return this.context.store.state.spec;
  }

  private get selection(): string[] {
    return this.context.store.state.selection;
  }

  // MARK: arrange

  align(mode: AlignMode): void {
    this.hooks.commit(alignItems(this.spec, this.selection, mode));
  }

  distribute(axis: "x" | "y"): void {
    this.hooks.commit(distributeItems(this.spec, this.selection, axis));
  }

  group(): void {
    const result = groupItems(this.spec, this.selection);
    if (result.group) this.hooks.commit(result.spec);
  }

  ungroup(): void {
    this.hooks.commit(ungroupItems(this.spec, this.selection));
  }

  /** Lock when anything selected is unlocked, else unlock (Miro's toggle). */
  toggleLock(): void {
    const ids = this.selection;
    if (ids.length === 0) return;
    const anyUnlocked = unlockedIds(this.spec, ids).some(
      (id) => !this.spec.frames.find((frame) => frame.id === id)?.locked
    );
    this.hooks.commit(setLocked(this.spec, ids, anyUnlocked));
  }

  // MARK: connectors

  insertShapeOnLine(): void {
    const id = this.selection[0];
    if (!id) return;
    const result = insertShapeOnConnector(this.spec, id);
    if (!result.id) return;
    this.hooks.commit(result.spec, { selection: [result.id] });
    this.hooks.editText(result.id, { isNew: true });
  }

  resetPath(): void {
    const id = this.selection[0];
    if (id) this.hooks.commit(setWaypoints(this.spec, id, []));
  }

  // MARK: tables + cards

  tableRow(add: boolean): void {
    const id = this.selection[0];
    if (id) this.hooks.commit(add ? addTableRow(this.spec, id) : removeTableRow(this.spec, id));
  }

  tableColumn(add: boolean): void {
    const id = this.selection[0];
    if (id)
      this.hooks.commit(add ? addTableColumn(this.spec, id) : removeTableColumn(this.spec, id));
  }

  tableHeader(): void {
    const id = this.selection[0];
    if (id) this.hooks.commit(toggleTableHeader(this.spec, id));
  }

  card(patch: CardPatch): void {
    const id = this.selection[0];
    if (id)
      this.hooks.commit(patchCard(this.spec, id, patch), {
        coalesceKey: `card-${Object.keys(patch).join()}`
      });
  }

  // MARK: links

  /** Link (or unlink) the whole text of the selection. */
  link(href: string | undefined): void {
    this.hooks.commit(setLink(this.spec, this.selection, href));
  }

  /** Open a link from the board in the host's browser. */
  openLink(url: string): void {
    const host = this.context.host;
    if (host.openExternal) host.openExternal(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  }

  // MARK: reactions

  react(emoji: string, delta: 1 | -1 = 1): void {
    const ids = this.selection.filter((id) => locate(this.spec, id));
    if (ids.length > 0) this.hooks.commit(react(this.spec, ids, emoji, delta));
  }

  reactOn(id: string, emoji: string, delta: 1 | -1): void {
    this.hooks.commit(react(this.spec, [id], emoji, delta));
  }

  // MARK: mind maps

  mindRoot(at: Point): void {
    const result = addMindRoot(this.spec, at);
    this.hooks.commit(result.spec, { selection: [result.id] });
    this.context.store.set({ tool: "select" }, "selection");
    this.hooks.editText(result.id, { isNew: true });
  }

  /** Tab on a mind node (or any shape): a child, ready to type. */
  mindChild(id = this.selection[0]): void {
    if (!id) return;
    const result = addMindChild(this.spec, id);
    if (!result.id) return;
    this.hooks.commit(result.spec, { selection: [result.id] });
    this.hooks.editText(result.id, { isNew: true });
  }

  /** Enter on a mind node: a sibling (on the root: a child), ready to type. */
  mindSibling(id = this.selection[0]): void {
    if (!id) return;
    const result = addMindSibling(this.spec, id);
    if (!result.id) return;
    this.hooks.commit(result.spec, { selection: [result.id] });
    this.hooks.editText(result.id, { isNew: true });
  }

  isMindNode(id: string | undefined): boolean {
    const element = id ? locate(this.spec, id)?.element : undefined;
    return element?.kind === "shape" && element.mind === true;
  }

  hasMindParent(id: string): boolean {
    return mindParent(this.spec, id) !== undefined;
  }

  // MARK: pen

  setPenMode(mode: PenMode): void {
    this.context.store.set({ tool: "draw", penMode: mode, selection: [] }, "selection");
  }
}
