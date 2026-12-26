/**
 * The design board's layout: a pure function from a design's preview listing
 * (`chat/chat-artifact-previews.ts`) to a whiteboard spec — the whiteboard
 * engine's `page` elements, one row per artifact folder under its title — and
 * the reconcile that keeps an existing board true to that listing. Pages the
 * board does not hold yet take the next free slot (beside their folder's last
 * page, else a new row at the bottom); pages absent from the design stay as
 * `missing` elements the lint reports. Nothing is dropped, nothing moved —
 * except the pages the design keeps off its board (`hidden`, the page's
 * manifest marker): they leave the board, and come back into the next free
 * slot beside their folder once shown again. Given the pages' links (`flows`),
 * the board's derived arrows follow them (`design-board-links.ts`).
 */

import { promotionUnit } from "../chat/chat-files.js";
import type { ArtifactPreviewUnit } from "../chat/chat-artifact-previews.js";
import { WhiteboardEditSession } from "../whiteboard/whiteboard-edit.js";
import { elementBoardRect, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { boardOwner, elementOwners, type ElementOwner } from "../whiteboard/whiteboard-owners.js";
import { applyDerivedFlows, type DerivedFlow } from "../design/design-board-links.js";
import { defaultPageBox, parseWhiteboardPage } from "../whiteboard/whiteboard-page-ref.js";
import { normalizeWhiteboardSpec, WHITEBOARD_LIMITS } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";

/**
 * Space between tiles, and between a row and the next.
 * @provenance design
 */
const TILE_GAP = 40;
/**
 * Height reserved for a row's title above its tiles.
 * @provenance design
 */
const TITLE_HEIGHT = 44;
/**
 * Board origin: the first title sits this far from the corner.
 * @provenance design
 */
const ORIGIN = 40;
/**
 * A row wraps once its next tile would end past this x (five default tiles).
 * @provenance design
 */
const ROW_LIMIT_X = 2000;
/**
 * Font size of a row title.
 * @provenance design
 */
const TITLE_FONT_SIZE = 20;

export interface DesignBoardReconcile {
  spec: WhiteboardSpec;
  /** Page refs placed by this pass. */
  added: string[];
  /** Ids of the page elements whose page is gone from the design. */
  missing: string[];
  /** Pages the board had no room for (element or coordinate cap). */
  omitted: number;
  /** The spec differs from the one given. */
  changed: boolean;
}

interface ListedPage {
  /** `<sessionId>/artifacts/<folder>/<page>.html`. */
  page: string;
  title: string | undefined;
}

interface ListedUnit {
  key: string;
  label: string;
  pages: ListedPage[];
}

/** A folder name as a row title: separators become spaces. */
function unitLabel(unit: string): string {
  const name = unit.slice(unit.lastIndexOf("/") + 1).replace(/\.html?$/i, "");
  return name.replace(/[-_]+/g, " ").trim() || name;
}

function listedUnits(
  units: readonly ArtifactPreviewUnit[],
  hidden: ReadonlySet<string>
): ListedUnit[] {
  return units.map((unit) => ({
    key: `${unit.sessionId}/${unit.unit}`,
    label: unitLabel(unit.unit),
    pages: unit.pages
      .map((page) => ({ page: `${unit.sessionId}/${page.ref}`, title: page.title }))
      .filter((page) => !hidden.has(page.page))
  }));
}

/** The folder key (`<sessionId>/artifacts/<folder>`) of a page reference. */
function unitKeyOf(page: string): string | undefined {
  const parsed = parseWhiteboardPage(page);
  return parsed ? `${parsed.sessionId}/${promotionUnit(parsed.ref) ?? parsed.ref}` : undefined;
}

function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width + TILE_GAP / 2 &&
    b.x < a.x + a.width + TILE_GAP / 2 &&
    a.y < b.y + b.height + TILE_GAP / 2 &&
    b.y < a.y + a.height + TILE_GAP / 2
  );
}

/** Everything on the board that takes room: frames and every element. */
function occupiedRects(spec: WhiteboardSpec): Rect[] {
  const rects: Rect[] = spec.frames.map((frame) => ({ ...frame.box }));
  for (const owner of elementOwners(spec)) {
    for (const element of owner.elements) {
      if (element.kind !== "stroke") rects.push(elementBoardRect(owner, element));
    }
  }
  return rects;
}

/** Page elements by folder key, each with its board rect. */
function boardPagesByUnit(spec: WhiteboardSpec): Map<string, Rect[]> {
  const byUnit = new Map<string, Rect[]>();
  for (const owner of elementOwners(spec)) {
    for (const element of owner.elements) {
      if (element.kind !== "page") continue;
      const key = unitKeyOf(element.page);
      if (key) byUnit.set(key, [...(byUnit.get(key) ?? []), elementBoardRect(owner, element)]);
    }
  }
  return byUnit;
}

const bottomOf = (rects: readonly Rect[]): number =>
  rects.reduce((bottom, rect) => Math.max(bottom, rect.y + rect.height), 0);

/** What a placement pass works on: the session, the board layer, the room taken, and the tally. */
interface Placement {
  session: WhiteboardEditSession;
  board: ElementOwner;
  occupied: Rect[];
  added: string[];
  omitted: number;
}

const TILE = defaultPageBox(undefined);

function fits(placement: Placement, rect: Rect): boolean {
  return (
    placement.board.elements.length < WHITEBOARD_LIMITS.freeElements &&
    rect.x + rect.width <= WHITEBOARD_LIMITS.coordinateMax &&
    rect.y + rect.height <= WHITEBOARD_LIMITS.coordinateMax
  );
}

function putPage(placement: Placement, page: ListedPage, at: { x: number; y: number }): boolean {
  const rect = { ...at, ...TILE };
  const element = fits(placement, rect)
    ? placement.session.addElement(placement.board, {
        kind: "page",
        page: page.page,
        ...(page.title ? { title: page.title } : {}),
        box: rect
      })
    : undefined;
  if (!element) {
    placement.omitted += 1;
    return false;
  }
  placement.occupied.push(rect);
  placement.added.push(page.page);
  return true;
}

interface Cursor {
  x: number;
  y: number;
  rowHeight: number;
}

/** A new row under everything on the board, with the folder's title when `label` is given. */
function startRow(placement: Placement, label: string | undefined): Cursor {
  const top = placement.occupied.length > 0 ? bottomOf(placement.occupied) + TILE_GAP : ORIGIN;
  const titled = label !== undefined && fits(placement, { x: ORIGIN, y: top, ...TILE });
  if (titled) {
    const title = placement.session.addElement(placement.board, {
      kind: "text",
      content: label,
      fontSize: TITLE_FONT_SIZE,
      box: { x: ORIGIN, y: top, width: 640, height: TITLE_HEIGHT - 12 }
    });
    if (title) placement.occupied.push(elementBoardRect(placement.board, title));
  }
  return { x: ORIGIN, y: top + (titled ? TITLE_HEIGHT : 0), rowHeight: 0 };
}

/** The slot right of `beside`, when the row has room and nothing is there. */
function slotBeside(placement: Placement, beside: Rect): { x: number; y: number } | undefined {
  const slot = { x: beside.x + beside.width + TILE_GAP, y: beside.y, ...TILE };
  return slot.x + slot.width <= ROW_LIMIT_X &&
    !placement.occupied.some((rect) => overlaps(slot, rect))
    ? { x: slot.x, y: slot.y }
    : undefined;
}

/** Place a folder's new pages: beside its last page on the board, else in a row of their own. */
function placeUnit(
  placement: Placement,
  unit: ListedUnit,
  fresh: readonly ListedPage[],
  shown: readonly Rect[]
): void {
  let beside = shown.reduce<Rect | undefined>(
    (last, rect) => (!last || rect.x + rect.width > last.x + last.width ? rect : last),
    undefined
  );
  let cursor = beside ? undefined : startRow(placement, unit.label);
  for (const page of fresh) {
    const slot = beside && !cursor ? slotBeside(placement, beside) : undefined;
    if (slot) {
      if (putPage(placement, page, slot)) beside = { ...slot, ...TILE };
      continue;
    }
    // A folder the board already shows, with no room beside it: the bottom row, untitled.
    cursor ??= startRow(placement, undefined);
    if (cursor.x > ORIGIN && cursor.x + TILE.width > ROW_LIMIT_X)
      cursor = { x: ORIGIN, y: cursor.y + cursor.rowHeight + TILE_GAP, rowHeight: 0 };
    if (putPage(placement, page, cursor)) {
      cursor.x += TILE.width + TILE_GAP;
      cursor.rowHeight = Math.max(cursor.rowHeight, TILE.height);
    }
  }
}

/**
 * Take the elements of hidden pages off the board; flag page elements whose
 * page is gone (clear the flag when it returns). Returns the ids that are gone.
 */
function flagMissingPages(
  session: WhiteboardEditSession,
  known: ReadonlySet<string>,
  hidden: ReadonlySet<string>,
  held: Set<string>
): string[] {
  const missing: string[] = [];
  for (const owner of elementOwners(session.spec)) {
    for (let index = owner.elements.length - 1; index >= 0; index -= 1) {
      const element = owner.elements[index];
      if (element?.kind !== "page") continue;
      if (hidden.has(element.page)) {
        session.removeElementAt(owner, index);
        continue;
      }
      held.add(element.page);
      const gone = !known.has(element.page);
      if (gone) missing.push(element.id);
      if (gone !== (element.missing === true))
        session.patchElementAt(owner, index, { missing: gone });
    }
  }
  return missing;
}

/**
 * Bring `base` in line with the design's pages: flag page elements whose page
 * is gone, then place every listed page the board does not hold. An empty
 * `base` yields the default layout.
 */
export function reconcileDesignBoard(
  base: WhiteboardSpec,
  units: readonly ArtifactPreviewUnit[],
  hidden: ReadonlySet<string> = new Set(),
  flows?: readonly DerivedFlow[]
): DesignBoardReconcile {
  const session = new WhiteboardEditSession(base);
  const listed = listedUnits(units, hidden);
  const known = new Set(listed.flatMap((unit) => unit.pages.map((page) => page.page)));
  const held = new Set<string>();
  const missing = flagMissingPages(session, known, hidden, held);
  const placement: Placement = {
    session,
    board: boardOwner(session.spec, true),
    occupied: occupiedRects(session.spec),
    added: [],
    omitted: 0
  };
  const shown = boardPagesByUnit(session.spec);
  for (const unit of listed) {
    const fresh = unit.pages.filter((page) => !held.has(page.page));
    if (fresh.length > 0) placeUnit(placement, unit, fresh, shown.get(unit.key) ?? []);
  }
  if (session.spec.elements?.length === 0) delete session.spec.elements;
  const connectorsBefore = JSON.stringify(session.spec.connectors);
  if (flows) applyDerivedFlows(session, flows);
  const flowsChanged = JSON.stringify(session.spec.connectors) !== connectorsBefore;
  if (session.spec.connectors?.length === 0) delete session.spec.connectors;
  const { elementsAdded, elementsUpdated, elementsRemoved } = session.changes;
  return {
    spec: session.spec,
    added: placement.added,
    missing,
    omitted: placement.omitted,
    changed: flowsChanged || elementsAdded + elementsUpdated + elementsRemoved > 0
  };
}

/** The empty board a design starts from, before its pages are laid out. */
export function emptyDesignBoard(title: string): WhiteboardSpec {
  return normalizeWhiteboardSpec({ title }).spec;
}
