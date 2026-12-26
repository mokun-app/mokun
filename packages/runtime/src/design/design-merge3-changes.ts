/** The changes a three-way take-over collects: their data shape and how one is recorded. */

import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import type { MergeNode } from "./design-merge3-tree.js";

export type ChangeSide = "theirs" | "ours" | "both";
export type ChangeAction = "changed" | "added" | "removed" | "reordered";
export type Resolution = "theirs" | "ours";

/** One element that differs between the copy and its source; data only, clients word it (`design-element-names.json`). */
export interface MergeChange {
  /** Stable for the same three inputs: the element's path in the page. */
  id: string;
  side: ChangeSide;
  action: ChangeAction;
  /** The element's tag (`style` for a rule of the design edits block). */
  tag: string;
  /** Its shown text (a rule: its selector), cut short. */
  text?: string;
}

export interface Patch {
  start: number;
  end: number;
  text: string;
  seq: number;
}

interface Pending extends MergeChange {
  patches: Patch[];
}

export interface Ctx {
  base: string;
  ours: string;
  theirs: string;
  twoWay: boolean;
  out: Pending[];
  seq: number;
}

export interface Trio {
  base: MergeNode;
  ours: MergeNode;
  theirs: MergeNode;
}

/**
 * Longest shown text a change carries (Latin-equivalent characters; a label, not a window size).
 * @provenance cap
 */
const MAX_LABEL_CHARS = 60;

export const sideOf = (baseIsOurs: boolean, baseIsTheirs: boolean): ChangeSide =>
  baseIsOurs ? "theirs" : baseIsTheirs ? "ours" : "both";

export function emit(
  ctx: Ctx,
  change: {
    id: string;
    side: ChangeSide;
    action: ChangeAction;
    label: Pick<MergeNode, "tag" | "text">;
  },
  patches: Array<Omit<Patch, "seq">>
): void {
  const { text } = change.label;
  ctx.out.push({
    id: change.id,
    side: ctx.twoWay ? "both" : change.side,
    action: change.action,
    tag: change.label.tag,
    ...(text ? { text: text.slice(0, latinEquivalentCutIndex(text, MAX_LABEL_CHARS)) } : {}),
    patches: patches.map((patch) => ({ ...patch, seq: ctx.seq++ }))
  });
}
