/**
 * Three-way merge for a board two parties edit at once — a person in the
 * editor (Mac, Tauri, or a standalone browser) and Mokun through its tool.
 * `base` is what the editor last loaded or saved, `mine` its buffer, `theirs`
 * what is on disk now. Every frame, element, connector, comment, and tweak
 * has an id, so each side's change lands on its own; only the same thing
 * changed on BOTH sides is a conflict — the editor keeps its version and
 * reports it. A deletion against an edit keeps the edited version.
 * An element one side MOVED to another owner (frame ↔ board) lands once, in
 * its new place, with the other side's field edits. A connector or comment
 * whose item is gone after the merge is dropped and reported — the result
 * never points at nothing.
 * Browser-safe; one implementation for every host.
 */

import { elementOwners } from "./whiteboard-owners.js";
import type {
  WhiteboardElement,
  WhiteboardFrame,
  WhiteboardSpec
} from "./whiteboard-spec-types.js";

export interface MergeResult {
  spec: WhiteboardSpec;
  /** Ids / field names both sides changed (mine kept). */
  conflicts: string[];
}

/** Plain "x" and rich {text:"x"} with no list/marks are the same content. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (key, item: unknown) => {
    if (key === "content" && typeof item === "string") return { text: item };
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const record = item as Record<string, unknown>;
      if (Array.isArray(record.marks) && record.marks.length === 0) {
        const { marks: _marks, ...rest } = record;
        return rest;
      }
    }
    return item;
  });
}

function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

function scalar<T>(base: T | undefined, mine: T, theirs: T, label: string, conflicts: string[]): T {
  if (same(mine, theirs) || (base !== undefined && same(theirs, base))) return mine;
  if (base !== undefined && same(mine, base)) return theirs;
  conflicts.push(label);
  return mine;
}

function list<T>(
  base: readonly T[],
  mine: readonly T[],
  theirs: readonly T[],
  id: (item: T) => string,
  conflicts: string[],
  both: (base: T | undefined, mine: T, theirs: T) => T,
  leaf = true
): T[] {
  const baseById = new Map(base.map((item) => [id(item), item]));
  const theirsById = new Map(theirs.map((item) => [id(item), item]));
  const mineIds = new Set(mine.map(id));
  const out: T[] = [];
  for (const item of mine) {
    const key = id(item);
    const before = baseById.get(key);
    const other = theirsById.get(key);
    if (other === undefined) {
      // Missing on disk: new on my side, or deleted by them — their deletion
      // wins only when I left the item untouched.
      if (before === undefined || !same(before, item)) {
        if (before !== undefined) conflicts.push(key);
        out.push(item);
      }
      continue;
    }
    if (same(item, other) || (before !== undefined && same(other, before))) out.push(item);
    else if (before !== undefined && same(item, before)) out.push(other);
    else {
      if (leaf) conflicts.push(key);
      out.push(both(before, item, other));
    }
  }
  for (const item of theirs) {
    const key = id(item);
    if (mineIds.has(key)) continue;
    const before = baseById.get(key);
    if (before === undefined) {
      out.push(item); // added by them
    } else if (!same(before, item)) {
      conflicts.push(key); // I deleted it, they changed it: keep theirs
      out.push(item);
    }
  }
  return out;
}

function mergeFrame(
  base: WhiteboardFrame | undefined,
  mine: WhiteboardFrame,
  theirs: WhiteboardFrame,
  conflicts: string[]
): WhiteboardFrame {
  const header = (frame: WhiteboardFrame): WhiteboardFrame => ({ ...frame, elements: [] });
  const merged = scalar(
    base ? header(base) : undefined,
    header(mine),
    header(theirs),
    mine.id,
    conflicts
  );
  return {
    ...merged,
    elements: list<WhiteboardElement>(
      base?.elements ?? [],
      mine.elements,
      theirs.elements,
      (element) => element.id,
      conflicts,
      (_base, element) => element
    )
  };
}

/** Where each element id sits: its owner's id (frame id, or "" for the board) and the element. */
function locate(spec: WhiteboardSpec): Map<string, { owner: string; element: WhiteboardElement }> {
  const out = new Map<string, { owner: string; element: WhiteboardElement }>();
  for (const owner of elementOwners(spec)) {
    for (const element of owner.elements)
      if (!out.has(element.id)) out.set(element.id, { owner: owner.id, element });
  }
  return out;
}

/** Same kind on both sides and every field taken whole from one of them, so the merged fields are still that kind. */
function asElement(fields: Record<string, unknown>): WhiteboardElement {
  return fields as unknown as WhiteboardElement;
}

/** Field-by-field three-way merge of one element; a field both sides changed keeps mine. */
function mergeFields(
  base: WhiteboardElement | undefined,
  mine: WhiteboardElement,
  theirs: WhiteboardElement
): { element: WhiteboardElement; conflict: boolean } {
  if (mine.kind !== theirs.kind) return { element: mine, conflict: true };
  const before = (base?.kind === mine.kind ? base : {}) as Record<string, unknown>;
  const m: Record<string, unknown> = { ...mine };
  const t: Record<string, unknown> = { ...theirs };
  const out: Record<string, unknown> = {};
  let conflict = false;
  for (const key of new Set([...Object.keys(m), ...Object.keys(t)])) {
    let value = m[key];
    if (!same(m[key], t[key]) && !same(t[key], before[key])) {
      if (same(m[key], before[key])) value = t[key];
      else conflict = true;
    }
    if (value !== undefined) out[key] = value;
  }
  return { element: asElement(out), conflict };
}

/**
 * An element moved between owners on one side and edited on the other shows
 * up in both owners after the per-owner merge. Keep ONE copy: in the owner the
 * mover chose, with both sides' field edits.
 */
function settleMovedElements(
  base: WhiteboardSpec,
  mine: WhiteboardSpec,
  theirs: WhiteboardSpec,
  spec: WhiteboardSpec,
  conflicts: string[]
): void {
  const counts = new Map<string, number>();
  for (const owner of elementOwners(spec))
    for (const element of owner.elements) counts.set(element.id, (counts.get(element.id) ?? 0) + 1);
  const repeated = [...counts].filter(([, count]) => count > 1).map(([id]) => id);
  if (repeated.length === 0) return;
  const [was, mineAt, theirsAt] = [locate(base), locate(mine), locate(theirs)];
  const settled = new Map<string, { owner: string; element: WhiteboardElement }>();
  for (const id of repeated) {
    const b = was.get(id);
    const m = mineAt.get(id);
    const t = theirsAt.get(id);
    if (!m || !t) continue;
    const mineMoved = m.owner !== b?.owner;
    const theirsMoved = t.owner !== b?.owner;
    const merged = mergeFields(b?.element, m.element, t.element);
    // The per-owner merge saw a deletion against an edit here; the real question is the fields.
    for (let index = conflicts.indexOf(id); index >= 0; index = conflicts.indexOf(id))
      conflicts.splice(index, 1);
    if (merged.conflict || (mineMoved && theirsMoved && m.owner !== t.owner)) conflicts.push(id);
    settled.set(id, {
      owner: mineMoved || !theirsMoved ? m.owner : t.owner,
      element: merged.element
    });
  }
  const emitted = new Set<string>();
  const place = (ownerId: string, elements: WhiteboardElement[]): WhiteboardElement[] =>
    elements.flatMap((element) => {
      const home = settled.get(element.id);
      if (!home) return [element];
      if (home.owner !== ownerId || emitted.has(element.id)) return [];
      emitted.add(element.id);
      return [home.element];
    });
  spec.frames = spec.frames.map((frame) => ({
    ...frame,
    elements: place(frame.id, frame.elements)
  }));
  const free = place("", spec.elements ?? []);
  // A kept element whose chosen owner holds no copy goes onto the board.
  for (const [id, home] of settled) if (!emitted.has(id)) free.push(home.element);
  spec.elements = free;
}

/** Connectors and comments whose item is gone are dropped and reported; votes/reactions follow. */
function dropDanglingReferences(spec: WhiteboardSpec, conflicts: string[]): void {
  const ids = new Set(spec.frames.map((frame) => frame.id));
  for (const owner of elementOwners(spec))
    for (const element of owner.elements) ids.add(element.id);
  const gone = (id: string | undefined) => id !== undefined && !ids.has(id);
  if (spec.connectors) {
    spec.connectors = spec.connectors.filter((item) => {
      const dangling = gone(item.from) || gone(item.to);
      if (dangling) conflicts.push(item.id);
      return !dangling;
    });
  }
  if (spec.comments) {
    spec.comments = spec.comments.filter((item) => {
      const dangling = item.anchor.elementId
        ? gone(item.anchor.elementId)
        : gone(item.anchor.frameId);
      if (dangling) conflicts.push(item.id);
      return !dangling;
    });
  }
  for (const key of ["votes", "reactions"] as const) {
    const tally = spec[key];
    if (tally) for (const id of Object.keys(tally)) if (!ids.has(id)) delete tally[id];
  }
}

export function mergeWhiteboard3(
  base: WhiteboardSpec,
  mine: WhiteboardSpec,
  theirs: WhiteboardSpec
): MergeResult {
  const conflicts: string[] = [];
  const keep = <T>(_base: T | undefined, item: T): T => item;
  const spec: WhiteboardSpec = {
    ...mine,
    title: scalar(base.title, mine.title, theirs.title, "title", conflicts),
    board: scalar(base.board, mine.board, theirs.board, "board", conflicts),
    tweaks: list(base.tweaks, mine.tweaks, theirs.tweaks, (tweak) => tweak.id, conflicts, keep),
    frames: list(
      base.frames,
      mine.frames,
      theirs.frames,
      (frame) => frame.id,
      conflicts,
      (b, m, t) => mergeFrame(b, m, t, conflicts),
      false
    )
  };
  const elements = list(
    base.elements ?? [],
    mine.elements ?? [],
    theirs.elements ?? [],
    (item) => item.id,
    conflicts,
    keep
  );
  const connectors = list(
    base.connectors ?? [],
    mine.connectors ?? [],
    theirs.connectors ?? [],
    (item) => item.id,
    conflicts,
    keep
  );
  const comments = list(
    base.comments ?? [],
    mine.comments ?? [],
    theirs.comments ?? [],
    (item) => item.id,
    conflicts,
    keep
  );
  const votes = scalar(base.votes ?? {}, mine.votes ?? {}, theirs.votes ?? {}, "votes", conflicts);
  const reactions = scalar(
    base.reactions ?? {},
    mine.reactions ?? {},
    theirs.reactions ?? {},
    "reactions",
    conflicts
  );
  delete spec.elements;
  delete spec.connectors;
  delete spec.comments;
  delete spec.votes;
  delete spec.reactions;
  if (elements.length > 0) spec.elements = elements;
  if (connectors.length > 0) spec.connectors = connectors;
  if (comments.length > 0) spec.comments = comments;
  if (Object.keys(votes).length > 0) spec.votes = { ...votes };
  if (Object.keys(reactions).length > 0) spec.reactions = { ...reactions };
  settleMovedElements(base, mine, theirs, spec, conflicts);
  if (spec.elements?.length === 0) delete spec.elements;
  dropDanglingReferences(spec, conflicts);
  if (spec.connectors?.length === 0) delete spec.connectors;
  if (spec.comments?.length === 0) delete spec.comments;
  return { spec, conflicts };
}

export function sameWhiteboard(a: WhiteboardSpec, b: WhiteboardSpec): boolean {
  return same(a, b);
}
