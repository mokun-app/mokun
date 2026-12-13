/**
 * Board-level document operations: comments, dot votes, frames, tweaks, and
 * starter templates. Pure `spec → spec`, re-normalized. Connectors live in
 * commands-connectors.ts.
 */

import { WhiteboardEditSession } from "../tools/whiteboard-edit.js";
import { elementBoardRect } from "../tools/whiteboard-geometry.js";
import { findOwnedElement } from "../tools/whiteboard-owners.js";
import { contentText } from "../tools/whiteboard-shorthand.js";
import {
  markArtifactCommentsSent,
  patchArtifactComment,
  sendableArtifactComments
} from "../tools/artifact-comment-model.js";
import { normalizeWhiteboardSpec } from "../tools/whiteboard-spec.js";
import type {
  WhiteboardComment,
  WhiteboardCommentAnchor,
  WhiteboardSpec
} from "../tools/whiteboard-spec-types.js";
import { truncate, truncateWithin } from "../utils/text-utils.js";
import { finalize, locate } from "./commands.js";
import { uid } from "./dom.js";
import { unionRect } from "./hit-test.js";

// MARK: comments

export function addComment(
  input: WhiteboardSpec,
  anchor: WhiteboardCommentAnchor
): { spec: WhiteboardSpec; id: string } {
  const id = uid("cm");
  const comment: WhiteboardComment = {
    id,
    anchor,
    text: "",
    author: "user",
    createdAt: new Date().toISOString()
  };
  return { spec: { ...input, comments: [...(input.comments ?? []), comment] }, id };
}

export function updateComment(
  input: WhiteboardSpec,
  id: string,
  patch: Partial<Pick<WhiteboardComment, "text" | "resolved" | "excluded" | "sentAt">>
): WhiteboardSpec {
  return {
    ...input,
    comments: (input.comments ?? []).map((item) =>
      item.id === id ? patchArtifactComment(item, patch) : item
    )
  };
}

export function removeComment(input: WhiteboardSpec, id: string): WhiteboardSpec {
  const comments = (input.comments ?? []).filter((item) => item.id !== id);
  const next: WhiteboardSpec = { ...input, comments };
  if (comments.length === 0) delete next.comments;
  return next;
}

/** Comments a Send carries: open, included, not yet sent, with text. */
export function sendableComments(spec: WhiteboardSpec): WhiteboardComment[] {
  return sendableArtifactComments(spec.comments);
}

function snippet(text: string, max = 40): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return truncateWithin(flat, max);
}

/** Short human label of what a comment points at. */
export function commentTargetLabel(spec: WhiteboardSpec, anchor: WhiteboardCommentAnchor): string {
  if (anchor.elementId) {
    const found = locate(spec, anchor.elementId);
    if (!found) return "Removed element";
    const element = found.element;
    if (element.kind === "text") return `Text · “${snippet(contentText(element.content))}”`;
    if (element.kind === "sticky") return `Sticky · “${snippet(contentText(element.content))}”`;
    if (element.kind === "shape") return `Shape · ${element.shape}`;
    if (element.kind === "image") return "Image";
    return "Sketch";
  }
  if (anchor.frameId)
    return `Frame · ${spec.frames.find((frame) => frame.id === anchor.frameId)?.name ?? anchor.frameId}`;
  return "Board";
}

/** One chat message with every sendable comment and its target id. */
export function commentMessage(spec: WhiteboardSpec): string | undefined {
  const lines = sendableComments(spec).map((comment) => {
    const target = comment.anchor.elementId ?? comment.anchor.frameId;
    const where = target
      ? `${target} (${commentTargetLabel(spec, comment.anchor)})`
      : `board at (${Math.round(comment.anchor.x ?? 0)}, ${Math.round(comment.anchor.y ?? 0)})`;
    return `- [${comment.id}] on ${where}: ${comment.text.trim()}`;
  });
  if (lines.length === 0) return undefined;
  return (
    `Comments on the whiteboard "${spec.title}":\n${lines.join("\n")}\n\n` +
    'Apply them on the board, then resolve each one with {op:"resolve_comment", id}.'
  );
}

export function markSent(input: WhiteboardSpec, ids: string[]): WhiteboardSpec {
  return { ...input, comments: markArtifactCommentsSent(input.comments ?? [], ids) };
}

// MARK: dot voting

export function vote(input: WhiteboardSpec, id: string, delta: 1 | -1): WhiteboardSpec {
  const votes = { ...(input.votes ?? {}) };
  const next = Math.max(0, Math.min(99, (votes[id] ?? 0) + delta));
  if (next === 0) delete votes[id];
  else votes[id] = next;
  const spec: WhiteboardSpec = { ...input, votes };
  if (Object.keys(votes).length === 0) delete spec.votes;
  return spec;
}

export function clearVotes(input: WhiteboardSpec): WhiteboardSpec {
  const spec = { ...input };
  delete spec.votes;
  return spec;
}

/** Vote ranking with readable labels, highest first. */
export function voteRanking(
  spec: WhiteboardSpec
): Array<{ id: string; votes: number; label: string }> {
  return Object.entries(spec.votes ?? {})
    .map(([id, votes]) => {
      const found = locate(spec, id);
      const label =
        found && "content" in found.element ? snippet(contentText(found.element.content), 60) : id;
      return { id, votes, label };
    })
    .sort((a, b) => b.votes - a.votes);
}

// MARK: frames + tweaks

export function patchFrame(
  input: WhiteboardSpec,
  id: string,
  patch: { name?: string; hidden?: boolean; notes?: string }
): WhiteboardSpec {
  const spec = structuredClone(input);
  const frame = spec.frames.find((item) => item.id === id);
  if (!frame) return input;
  if (patch.name !== undefined && patch.name.trim())
    frame.name = truncate(patch.name.trim(), 120, "");
  if (patch.hidden !== undefined) {
    if (patch.hidden) frame.hidden = true;
    else delete frame.hidden;
  }
  if (patch.notes !== undefined) {
    if (patch.notes) frame.notes = patch.notes;
    else delete frame.notes;
  }
  return finalize(spec);
}

/**
 * Miro's "Create frame": a new frame around the selected items (with some
 * air), and they move into it — free items and items from other frames alike.
 */
export function frameAround(
  input: WhiteboardSpec,
  ids: string[]
): { spec: WhiteboardSpec; id: string | undefined } {
  const session = new WhiteboardEditSession(input);
  const items = ids.flatMap((id) => {
    const found = findOwnedElement(session.spec, id);
    return found ? [found] : [];
  });
  const bounds = unionRect(items.map(({ owner, element }) => elementBoardRect(owner, element)));
  if (!bounds) return { spec: input, id: undefined };
  const pad = 40;
  const id = uid("frame");
  const frame = session.addFrame({
    id,
    x: bounds.x - pad,
    y: bounds.y - pad,
    w: bounds.width + pad * 2,
    h: bounds.height + pad * 2
  });
  if (!frame) return { spec: input, id: undefined };
  for (const { owner, element } of items) {
    const rect = elementBoardRect(owner, element);
    owner.elements.splice(owner.elements.indexOf(element), 1);
    if (element.kind !== "stroke")
      element.box = { ...element.box, x: rect.x - frame.box.x, y: rect.y - frame.box.y };
    frame.elements.push(element);
  }
  return { spec: finalize(session.spec), id };
}

export function moveFrameInOrder(
  input: WhiteboardSpec,
  id: string,
  offset: -1 | 1
): WhiteboardSpec {
  const frames = [...input.frames];
  const index = frames.findIndex((frame) => frame.id === id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= frames.length) return input;
  const [frame] = frames.splice(index, 1);
  frames.splice(target, 0, frame!);
  return { ...input, frames };
}

export function setTweak(
  input: WhiteboardSpec,
  id: string,
  value: string | number
): WhiteboardSpec {
  return finalize({
    ...input,
    tweaks: input.tweaks.map((tweak) => (tweak.id === id ? { ...tweak, value } : tweak))
  });
}

export function addTweak(
  input: WhiteboardSpec,
  frameId: string,
  kind: "color" | "number"
): WhiteboardSpec {
  const id = uid("tweak");
  const tweak =
    kind === "color"
      ? { id, label: "Background", kind, value: "#ffffff" }
      : { id, label: "Text size", kind, value: 18, min: 8, max: 72 };
  const spec = structuredClone(input);
  spec.tweaks.push(tweak);
  const frame = spec.frames.find((item) => item.id === frameId);
  if (frame) {
    frame.tweakIds.push(id);
    if (kind === "number") {
      for (const element of frame.elements)
        if (element.kind === "text" && !element.sizeTweak) element.sizeTweak = id;
    }
  }
  return finalize(spec);
}

// MARK: templates

type StickyRow = { name: string; color: string; notes: string[] };

function columns(title: string, rows: StickyRow[], width = 460): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title,
    frames: rows.map((row, index) => ({
      name: row.name,
      x: 40 + index * (width + 60),
      y: 60,
      w: width,
      h: 640,
      elements: [
        { text: row.name, size: 26, bold: true, x: 24, y: 20, w: width - 48, h: 44 },
        ...row.notes.map((note, noteIndex) => ({
          sticky: note,
          color: row.color,
          x: 24 + (noteIndex % 2) * 214,
          y: 84 + Math.floor(noteIndex / 2) * 214,
          w: 196,
          h: 196
        }))
      ]
    }))
  }).spec;
}

export const TEMPLATES: Array<{
  id: string;
  name: string;
  description: string;
  build(): WhiteboardSpec;
}> = [
  {
    id: "retro",
    name: "Retrospective",
    description: "Went well · Improve · Actions",
    build: () =>
      columns("Retrospective", [
        { name: "Went well", color: "green", notes: ["", ""] },
        { name: "To improve", color: "pink", notes: ["", ""] },
        { name: "Actions", color: "blue", notes: [""] }
      ])
  },
  {
    id: "brainstorm",
    name: "Brainstorming",
    description: "Question + idea wall",
    build: () =>
      normalizeWhiteboardSpec({
        title: "Brainstorming",
        frames: [
          {
            name: "Ideas",
            x: 40,
            y: 60,
            w: 1100,
            h: 720,
            elements: [
              { text: "How might we …?", size: 34, bold: true, x: 32, y: 28, w: 1000, h: 52 },
              ...Array.from({ length: 6 }, (_, index) => ({
                sticky: "",
                color: "yellow",
                x: 32 + (index % 4) * 220,
                y: 110 + Math.floor(index / 4) * 220,
                w: 196,
                h: 196
              }))
            ]
          }
        ]
      }).spec
  },
  {
    id: "kanban",
    name: "Kanban",
    description: "To do · Doing · Done",
    build: () =>
      columns(
        "Kanban",
        [
          { name: "To do", color: "yellow", notes: ["", ""] },
          { name: "Doing", color: "orange", notes: [""] },
          { name: "Done", color: "green", notes: [] }
        ],
        440
      )
  },
  {
    id: "swot",
    name: "SWOT",
    description: "Strengths · Weaknesses · Opportunities · Threats",
    build: () => {
      const quad = (name: string, color: string, x: number, y: number) => ({
        name,
        x,
        y,
        w: 520,
        h: 420,
        elements: [
          { text: name, size: 24, bold: true, x: 24, y: 18, w: 460, h: 40 },
          { sticky: "", color, x: 24, y: 80, w: 196, h: 196 }
        ]
      });
      return normalizeWhiteboardSpec({
        title: "SWOT",
        frames: [
          quad("Strengths", "green", 40, 60),
          quad("Weaknesses", "pink", 620, 60),
          quad("Opportunities", "blue", 40, 540),
          quad("Threats", "orange", 620, 540)
        ]
      }).spec;
    }
  },
  {
    id: "blank",
    name: "Blank frame",
    description: "One empty frame",
    build: () =>
      normalizeWhiteboardSpec({
        title: "Whiteboard",
        frames: [{ name: "Frame 1", x: 40, y: 60, w: 960, h: 600 }]
      }).spec
  }
];

/** Keep the board's title (the file) and take the template's frames. */
export function applyTemplate(input: WhiteboardSpec, templateId: string): WhiteboardSpec {
  const template = TEMPLATES.find((item) => item.id === templateId);
  if (!template) return input;
  const built = template.build();
  return finalize({
    ...built,
    title: input.title && input.title !== "Whiteboard" ? input.title : built.title,
    board: input.board
  });
}
