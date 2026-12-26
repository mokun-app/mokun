/**
 * The full-spec merge: a model's whole or partial spec onto the saved board,
 * through the edit session's primitives.
 */

import { asScalarString, isRecord } from "../utils/unknown-record.js";
import { mergeLook } from "./whiteboard-design.js";
import { WhiteboardEditSession, type WhiteboardEditResult } from "./whiteboard-edit.js";
import { wantsRemoval } from "./whiteboard-element-edit.js";
import { coerceWhiteboardInput } from "./whiteboard-input-coerce.js";
import { boardOwner } from "./whiteboard-owners.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";

type Raw = Record<string, unknown>;

function parseRaw(input: unknown): Raw {
  const coerced = coerceWhiteboardInput(input);
  return isRecord(coerced) ? coerced : {};
}

/**
 * Merge a model's full-or-partial spec onto the saved board. Omitted frames,
 * elements, and frame keys all stay; `notes: ""` clears; `remove: true` on a
 * frame or element deletes it. Tweaks merge per id.
 */
export function mergeWhiteboardSpec(
  previous: WhiteboardSpec,
  incomingRaw: unknown
): WhiteboardEditResult {
  const raw = parseRaw(incomingRaw);
  const session = new WhiteboardEditSession(previous);
  // Frames, elements and comments are not merged from this reading, so it reports nothing on them.
  const { spec: incoming, dropped } = normalizeWhiteboardSpec({
    ...raw,
    frames: [],
    elements: [],
    comments: []
  });
  session.dropped.push(...dropped);

  if (raw.title !== undefined) session.spec.title = incoming.title;
  if (isRecord(raw.board)) {
    session.spec.board = {
      color: raw.board.color === undefined ? previous.board.color : incoming.board.color,
      ...mergeLook(previous.board, incoming.board, raw.board)
    };
  }
  if (Array.isArray(raw.tweaks)) {
    const byId = new Map(session.spec.tweaks.map((tweak) => [tweak.id, tweak]));
    for (const tweak of incoming.tweaks) byId.set(tweak.id, { ...byId.get(tweak.id), ...tweak });
    session.spec.tweaks = [...byId.values()];
  }

  const frameValues = Array.isArray(raw.frames) ? raw.frames : [];
  for (const value of frameValues) {
    if (!isRecord(value)) continue;
    const frame =
      session.findFrame(value.id) ??
      (value.id === undefined ? session.findFrame(value.name) : undefined);
    if (wantsRemoval(value)) {
      if (frame) session.removeFrame(frame);
      else session.errors.push(`remove: no frame "${asScalarString(value.id ?? value.name)}"`);
    } else if (frame) {
      session.patchFrame(frame, value);
    } else {
      session.addFrame(value);
    }
  }
  // Free board items merge by id (or identical content) like frame elements.
  for (const [index, value] of (Array.isArray(raw.elements) ? raw.elements : []).entries()) {
    session.upsertElement(boardOwner(session.spec, true), value, index);
  }
  for (const value of Array.isArray(raw.connectors) ? raw.connectors : []) {
    if (!isRecord(value)) continue;
    if (wantsRemoval(value)) session.disconnect(value);
    else session.connect(value);
  }
  return session.result();
}
