/**
 * Whiteboard edit ops — the short way to change a live board. Instead of
 * re-sending the whole spec, the model sends only what changes:
 *
 *   {op:"add", frame:"Ideas", text:"Offline mode"}        (flows into place)
 *   {op:"update", id:"el_3", text:"…", color:"#e0501a"}
 *   {op:"move", id:"el_3", x:40, y:220}
 *   {op:"remove", id:"el_3"}
 *   {op:"add_frame", name:"Risks", elements:[{text:"Budget"}]}
 *   {op:"update_frame", frame:"Risks", notes:"…"} / {op:"remove_frame", frame:"Risks"}
 *   {op:"update_board", title:"…", color:"#f4f0e8"}
 *   {op:"add", frame:"Ideas", sticky:"Offline mode", color:"pink"}
 *   {op:"add", frame:"board", shape:"diamond", text:"Ship?", x, y}  (free item, board coords)
 *   {op:"add", mindmap:"Topic", children:["A", {text:"B", children:["B1"]}]}  (laid-out mind map)
 *   {op:"connect", from:"el_1", to:"el_2", label:"leads to"} / {op:"disconnect", id}
 *   {op:"comment", on:"el_1", text:"…"} / {op:"resolve_comment", id:"cm_…"}
 *
 * Ops apply to the SAVED board (with the user's edits), in order, through the
 * same primitives as the full-spec merge. A bad op is reported, never silent.
 */

import { asScalarString } from "../utils/unknown-record.js";
import {
  mergeWhiteboardSpec,
  WhiteboardEditSession,
  type WhiteboardEditResult
} from "./whiteboard-edit.js";
import { coerceWhiteboardInput, parseJsonText } from "./whiteboard-input-coerce.js";
import { addMindMap, splitMindMapInput } from "./whiteboard-mindmap-input.js";
import { isMindMapInput, nodeWords } from "./whiteboard-mindmap-read.js";
import { boardOwner, type ElementOwner } from "./whiteboard-owners.js";
import { contentText } from "./whiteboard-shorthand.js";
import { WHITEBOARD_MIND_MAP_FORM, WHITEBOARD_MIND_NODE_OP } from "./whiteboard-element-forms.js";
import type { WhiteboardSpec } from "./whiteboard-spec.js";

type Raw = Record<string, unknown>;

const OP_ALIASES: Record<string, string> = {
  add: "add",
  add_element: "add",
  add_text: "add",
  add_shape: "add",
  create: "add",
  add_mindmap: "add",
  add_mind_map: "add",
  mindmap: "add",
  mind_map: "add",
  update: "update",
  update_element: "update",
  edit: "update",
  set: "update",
  move: "update",
  resize: "update",
  remove: "remove",
  remove_element: "remove",
  delete: "remove",
  delete_element: "remove",
  add_frame: "add_frame",
  create_frame: "add_frame",
  update_frame: "update_frame",
  edit_frame: "update_frame",
  move_frame: "update_frame",
  rename_frame: "update_frame",
  remove_frame: "remove_frame",
  delete_frame: "remove_frame",
  update_board: "update_board",
  set_board: "update_board",
  board: "update_board",
  connect: "connect",
  add_connector: "connect",
  arrow: "connect",
  link: "connect",
  disconnect: "disconnect",
  remove_connector: "disconnect",
  comment: "comment",
  add_comment: "comment",
  reply: "comment",
  resolve_comment: "resolve_comment",
  resolve: "resolve_comment"
};

export const WHITEBOARD_OP_NAMES = [
  "add",
  "update",
  "remove",
  "add_frame",
  "update_frame",
  "remove_frame",
  "update_board",
  "connect",
  "disconnect",
  "comment",
  "resolve_comment"
];

function isRaw(value: unknown): value is Raw {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Local models often JSON-stringify arrays — the op list, one op, or a list
 * inside an op (`points`, `elements`, a `{x, y}` end): accept every form.
 */
export function coerceWhiteboardOps(value: unknown): unknown[] {
  const parsed = coerceWhiteboardInput(value);
  const list = Array.isArray(parsed) ? parsed : isRaw(parsed) ? [parsed] : [];
  return list.map((op) => coerceWhiteboardInput(parseJsonText(op, "object")));
}

function strip(raw: Raw, ...keys: string[]): Raw {
  const next = { ...raw };
  for (const key of keys) delete next[key];
  return next;
}

const FRAME_ID_RE = /^frame_[a-z0-9_]+$/i;

/**
 * Target of an `add`: the named frame, the board itself (`frame: "board"`, a
 * free item), else the last frame, else a new one.
 */
function targetFrame(session: WhiteboardEditSession, raw: Raw): ElementOwner | undefined {
  const ref = raw.frame ?? raw.frameId ?? raw.in ?? raw.to;
  if (ref !== undefined) {
    const frame = session.findFrame(ref);
    if (frame) return frame;
    if (typeof ref === "string" && ref.trim().toLowerCase() === "board")
      return boardOwner(session.spec, true);
    // A missing frame ID is a stale reference, never a name to create a frame under.
    if (typeof ref === "string" && FRAME_ID_RE.test(ref.trim())) return undefined;
    // A named-but-missing frame is created — "add to Risks" on a new board works.
    if (typeof ref === "string" && ref.trim()) return session.addFrame({ name: ref.trim() });
    return undefined;
  }
  return session.spec.frames.at(-1) ?? session.addFrame({});
}

/**
 * A key holding a quote followed by `:` or `,` is JSON that came apart
 * (`"id': 'el_1', "` — Python-style quotes inside a JSON string). Such an
 * op's fields are unreliable: it is rejected, naming the key, instead of
 * running with half its data. (A topic key like "Risks & Q3" stays valid.)
 */
const GARBLED_KEY_RE = /['"]\s*[:,]/;

function garbledKeys(raw: Raw): string[] {
  return Object.keys(raw).filter((key) => GARBLED_KEY_RE.test(key));
}

/** Keys that name the element an op acts on (`text` too, for ops that do not set text). `element` is a wrapper, not a ref. */
const TARGET_KEYS = ["id", "target", "elementId", "ref"] as const;

function targetRef(raw: Raw, textIsTarget: boolean): unknown {
  for (const key of TARGET_KEYS) if (raw[key] !== undefined) return raw[key];
  return textIsTarget ? raw.text : undefined;
}

type FoundElement = { owner: ElementOwner; index: number };

/** The element an op names, or the error that says why none (and what to send). */
function findTarget(
  session: WhiteboardEditSession,
  raw: Raw,
  label: string,
  opName: string,
  textIsTarget: boolean
): FoundElement | string {
  const ref = targetRef(raw, textIsTarget);
  if (ref === undefined || ref === "") {
    return `${label} (${opName}): names no element — add "id" from the board outline (or the item's exact words), e.g. {op:"${opName}", id:"el_…"${opName === "remove" ? "" : ", x:40, y:120"}}`;
  }
  const found = session.findElementRef(ref);
  if (found && "ambiguous" in found) {
    return `${label} (${opName}): "${asScalarString(ref)}" matches ${found.ambiguous.length} items (${found.ambiguous.slice(0, 5).join(", ")}) — use one id`;
  }
  return (
    found ??
    `${label} (${opName}): no element "${asScalarString(ref)}" — ids are in the board outline of the last result`
  );
}

/**
 * Add `item` (words, or words with children) under the mind node `parentRef`,
 * laid out with its map. A `parent` that names a frame is the container; one
 * that names no mind node adds the item plainly into `frameRef` and says so
 * (fail open: the item is never lost to a wrong parent), else it is an error.
 */
function addUnderMindNode(
  session: WhiteboardEditSession,
  parentRef: unknown,
  item: Raw,
  label: string,
  frameRef: unknown
): void {
  const found = session.findElementRef(parentRef);
  const node = found && !("ambiguous" in found) ? found.owner.elements[found.index] : undefined;
  if (found && !("ambiguous" in found) && node?.kind === "shape" && node.mind) {
    const words = contentText(node.content ?? "");
    addMindMap(
      session,
      found.owner,
      { mindmap: words, children: [{ ...item, text: nodeWords(item) }] },
      label
    );
    return;
  }
  const container = session.findFrame(parentRef);
  const frame =
    container ?? (frameRef !== undefined ? targetFrame(session, { frame: frameRef }) : undefined);
  if (!frame) {
    session.errors.push(
      `${label}: parent "${String(parentRef)}" is not a mind-map node — a mind map starts as ONE element ` +
        `{op:"add", frame, mindmap:"Topic", children:[…]}; then add a node: ${WHITEBOARD_MIND_NODE_OP}`
    );
    return;
  }
  if (!container) {
    session.dropped.push(
      `${label}: parent "${String(parentRef)}" is not a mind-map node, so this is a plain item — ` +
        `a mind map is ONE element ${WHITEBOARD_MIND_MAP_FORM}; add a node to it: ${WHITEBOARD_MIND_NODE_OP}`
    );
  }
  if (isMindMapInput(item)) addMindMap(session, frame, item, label);
  else session.upsertElement(frame, item);
}

/**
 * Apply `opsInput` to the saved board. `labels` names each op in errors and
 * notes (default `op N`; the maps pulled out of a board input pass theirs).
 */
export function applyWhiteboardOps(
  base: WhiteboardSpec,
  opsInput: unknown,
  labels?: ReadonlyArray<string>
): WhiteboardEditResult {
  const session = new WhiteboardEditSession(base);
  for (const [index, value] of coerceWhiteboardOps(opsInput).entries())
    applyOp(session, value, index, labels?.[index] ?? `op ${index + 1}`);
  return session.result();
}

/** `add`: an element into a frame, or a node under a mind-map node. */
function opAdd(session: WhiteboardEditSession, raw: Raw, label: string, index: number): void {
  // `{op:"add", parent:"Risiken", text:"Vendor Lock-in"}`: a new node under a mind-map node.
  const parentRef = raw.parent ?? raw.under ?? raw.parentId;
  if (parentRef !== undefined) {
    const item = strip(raw, "parent", "under", "parentId", "frame", "frameId", "in", "to");
    addUnderMindNode(session, parentRef, item, label, raw.frame ?? raw.frameId ?? raw.in);
    return;
  }
  const frame = targetFrame(session, raw);
  const item = strip(raw, "frame", "frameId", "in", "to");
  if (!frame)
    session.errors.push(
      `${label}: no frame "${asScalarString(raw.frame ?? raw.frameId ?? raw.in ?? raw.to)}" to add into — use a frame id or name from the board outline (a new name creates the frame)`
    );
  else if (isMindMapInput(item)) addMindMap(session, frame, item, label);
  else session.addElement(frame, item, index);
}

/** `update` / `move` / `resize`: patch one element, moving it to another frame when asked. */
function opUpdate(session: WhiteboardEditSession, raw: Raw, label: string, opName: string): void {
  // `move`/`resize` change no words: their `text` names the item.
  const textIsTarget = opName === "move" || opName === "resize";
  const found = findTarget(session, raw, label, opName, textIsTarget);
  if (typeof found === "string") {
    session.errors.push(found);
    return;
  }
  let { owner, index: at } = found;
  // `frame` on an update moves the item there — never silently ignored.
  if (raw.frame !== undefined || raw.frameId !== undefined) {
    const target = targetFrame(session, { frame: raw.frame ?? raw.frameId });
    if (!target) {
      session.errors.push(
        `${label} (${opName}): no frame "${String(raw.frame ?? raw.frameId)}" — use a frame name or id from the board outline, or "board"`
      );
      return;
    }
    if (target.id !== owner.id) {
      const moved = session.moveElementTo(
        owner,
        at,
        target,
        raw.x !== undefined || raw.y !== undefined
      );
      if (moved === undefined) return;
      session.changes.elementsUpdated += 1;
      [owner, at] = [target, moved];
    }
  }
  session.patchElementAt(
    owner,
    at,
    strip(raw, ...TARGET_KEYS, "frame", "frameId", ...(textIsTarget ? ["text"] : []))
  );
  session.fitOwner(owner);
}

/** `remove`: an element, else a connector, else a frame. */
function opRemove(session: WhiteboardEditSession, raw: Raw, label: string, opName: string): void {
  // One delete for anything the outline lists: an element, else a connector, else a frame.
  const ref = targetRef(raw, true);
  const key = typeof ref === "string" ? ref.trim() : "";
  if (key && (session.spec.connectors ?? []).some((connector) => connector.id === key)) {
    session.disconnect({ id: key });
    return;
  }
  const found = findTarget(session, raw, label, opName, true);
  const frame =
    typeof found === "string" && !found.includes(" matches ") ? session.findFrame(key) : undefined;
  if (frame) session.removeFrame(frame);
  else if (typeof found === "string") session.errors.push(found);
  else session.removeElementAt(found.owner, found.index);
}

/** `add_frame`: a frame by name (an existing one is extended), with its mind maps laid out. */
function opAddFrame(session: WhiteboardEditSession, raw: Raw, label: string): void {
  // `{op:"add_frame", frame:"Risks"}`: the frame ref is the new frame's name.
  const frameRef = typeof raw.frame === "string" && raw.frame.trim() ? raw.frame.trim() : undefined;
  const frameRaw = strip(raw, "frame");
  if (frameRef && frameRaw.name === undefined && frameRaw.title === undefined)
    frameRaw.name = frameRef;
  else if (frameRaw.name === undefined && typeof frameRaw.title === "string")
    frameRaw.name = frameRaw.title;
  // Mind maps inside the new frame are added after it, laid out, through the same op path.
  const split = splitMindMapInput({ frames: [frameRaw] });
  const frameInput = (split.rest.frames as Raw[])[0] ?? frameRaw;
  // Adding a frame that already exists (by name) adds into it — never a twin.
  const existing = session.findFrame(frameInput.name);
  const frame = existing ?? session.addFrame(frameInput);
  if (existing) session.patchFrame(existing, strip(frameInput, "name", "title"));
  session.dropped.push(...split.notes.map((note) => `${label}: ${note}`));
  if (!frame) return;
  // The frame's maps (and items linked under a node elsewhere) go into the frame this op made or found.
  const splitRef =
    typeof frameInput.id === "string" && frameInput.id.trim()
      ? frameInput.id.trim()
      : frameInput.name;
  for (const [at, op] of split.ops.entries()) {
    const target = op.op === "add" && op.frame === splitRef ? { ...op, frame: frame.id } : op;
    applyOp(session, target, at, `${label} (${split.labels[at]})`);
  }
}

/** `update_frame` / `remove_frame`. */
function opUpdateOrRemoveFrame(
  session: WhiteboardEditSession,
  raw: Raw,
  label: string,
  name: string
): void {
  const frame = session.findFrame(raw.frame ?? raw.id ?? raw.name);
  if (!frame) {
    session.errors.push(`${label}: no frame "${asScalarString(raw.frame ?? raw.id ?? raw.name)}"`);
  } else if (name === "remove_frame") {
    session.removeFrame(frame);
  } else {
    const patch = strip(raw, "frame", "id");
    // `name` identifies the frame only when `frame`/`id` did not.
    if (raw.frame === undefined && raw.id === undefined) delete patch.name;
    if (typeof raw.rename === "string") patch.name = raw.rename;
    session.patchFrame(frame, patch);
  }
}

function applyOp(
  session: WhiteboardEditSession,
  value: unknown,
  index: number,
  label: string
): void {
  if (!isRaw(value)) {
    session.errors.push(`${label}: not an object`);
    return;
  }
  // Only the key that named the op is consumed: with `op` present, `type` names the element ("table").
  const opKey = value.op !== undefined ? "op" : value.action !== undefined ? "action" : "type";
  const opName = asScalarString(value[opKey]).trim().toLowerCase();
  const name = OP_ALIASES[opName];
  const raw = strip(value, opKey);
  const garbled = garbledKeys(raw);
  if (garbled.length > 0) {
    session.errors.push(
      // Quoted values masked, so the same mistake on 17 ops groups into one line.
      `${label} (${opName || "?"}): not applied — its JSON came apart (key ${JSON.stringify(garbled[0]!.replace(/:\s*'[^']*'/g, ": '…'"))} mixes quote styles). ` +
        `Send plain JSON with double quotes: {"op":"${name === "update" ? "move" : opName || "update"}","id":"el_…","x":40,"y":120}`
    );
    return;
  }
  // `{op:"add_mindmap", text:"Topic", …}`: the op name says what the item is.
  if (opName.replace(/_/g, "").endsWith("mindmap") && !isMindMapInput({ ...raw }))
    raw.mindmap = raw.text ?? raw.root ?? raw.topic ?? true;
  switch (name) {
    case "add":
      return opAdd(session, raw, label, index);
    case "update":
      return opUpdate(session, raw, label, opName);
    case "remove":
      return opRemove(session, raw, label, opName);
    case "add_frame":
      return opAddFrame(session, raw, label);
    case "update_frame":
    case "remove_frame":
      return opUpdateOrRemoveFrame(session, raw, label, name);
    case "update_board": {
      const board = strip(raw, "title");
      const merged = mergeWhiteboardSpec(session.spec, {
        ...(raw.title !== undefined ? { title: raw.title } : {}),
        board: isRaw(raw.board) ? raw.board : board
      });
      session.dropped.push(...merged.dropped.map((note) => `${label}: ${note}`));
      session.spec.title = merged.spec.title;
      session.spec.board = merged.spec.board;
      break;
    }
    case "connect":
      session.connect(raw);
      break;
    case "disconnect":
      session.disconnect(raw);
      break;
    case "comment":
      session.addComment(raw, "mokun");
      break;
    case "resolve_comment":
      session.resolveComment(raw.id);
      break;
    default:
      session.errors.push(
        `${label}: unknown op "${asScalarString(value.op)}" — use ${WHITEBOARD_OP_NAMES.join(", ")}`
      );
  }
}
