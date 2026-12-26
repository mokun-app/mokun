/**
 * Whiteboard QA + outline. The renderer owns every byte of the board's HTML,
 * so the model-markup HTML QA (theme toggle, localStorage, responsive CSS…)
 * does not apply — nothing the model could change would satisfy it. What a
 * deterministic renderer cannot prevent is layout: text that outgrows its box,
 * items that partly cover each other, and elements hanging outside their frame
 * — and a diagram convention the model's shapes miss (a flowchart decision that
 * is not a diamond). Those come back as HINTS (status `info`, never
 * actionable): a live board is never "not done", and no shape is flipped by a guess.
 */

import type {
  ArtifactQualityCheck,
  ArtifactQualityReport
} from "../tools/artifact/artifact-manifest.js";
import {
  findOwnedElement,
  isBoardOwner,
  ownedElements,
  visibleOwners
} from "./whiteboard-owners.js";
import { contentText, estimateTextHeight } from "./whiteboard-shorthand.js";
import { whiteboardPageName } from "./whiteboard-page-ref.js";
import { elementWords } from "./whiteboard-spec-elements.js";
import { STICKY_LINE_HEIGHT, STICKY_PADDING } from "./whiteboard-spec-kinds.js";
import { type WhiteboardElement, type WhiteboardSpec } from "./whiteboard-spec.js";
import { WHITEBOARD_DEFAULT_TEXT_COLOR } from "./whiteboard-colors.js";

const MAX_HINTS = 8; // @provenance cap

function snippet(text: string, max = 48): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/**
 * Layout problems, each with the op that fixes it — the model reads a hint
 * and can send it back as is, instead of guessing sizes.
 */
export function whiteboardHints(spec: WhiteboardSpec): string[] {
  const hints: string[] = [...missingPageHints(spec), ...decisionHints(spec)];
  for (const owner of visibleOwners(spec)) {
    const frameName = spec.frames.find((frame) => frame.id === owner.id)?.name ?? owner.id;
    const where = isBoardOwner(owner) ? "on the board" : `in "${frameName}"`;
    const tiny = tinyBoxesHint(owner.elements, where);
    if (tiny) hints.unshift(tiny);
    let needWidth = owner.box.width;
    let needHeight = owner.box.height;
    const outside: string[] = [];
    for (const element of owner.elements) {
      if (element.kind === "stroke") continue;
      const { box } = element;
      if (element.kind === "text" || element.kind === "sticky") {
        const padding = element.kind === "sticky" ? STICKY_PADDING : 0;
        const needed =
          estimateTextHeight(
            contentText(element.content),
            element.fontSize,
            Math.max(20, box.width - padding),
            element.kind === "text" ? element.lineHeight : STICKY_LINE_HEIGHT
          ) + padding;
        if (needed > box.height * 1.15) {
          hints.push(
            `${element.id} ${where}: text needs ~${needed}px, box is ${Math.round(box.height)}px → ` +
              `{op:"update", id:"${element.id}", h:${needed}} (or shorten the text)`
          );
        }
      }
      if (
        !isBoardOwner(owner) &&
        (box.x < 0 ||
          box.y < 0 ||
          box.x + box.width > owner.box.width + 1 ||
          box.y + box.height > owner.box.height + 1)
      ) {
        outside.push(element.id);
        needWidth = Math.max(needWidth, box.x + box.width + 24);
        needHeight = Math.max(needHeight, box.y + box.height + 24);
      }
    }
    const overlap = overlapHint(owner.elements, where);
    if (overlap) hints.push(overlap);
    // One hint per frame: every item that sticks out, and the frame size that holds them.
    if (outside.length > 0) {
      hints.push(
        `${outside.slice(0, 4).join(", ")}${outside.length > 4 ? ` +${outside.length - 4}` : ""} ${where} stick out of the frame → ` +
          `{op:"update_frame", frame:"${frameName}", w:${Math.round(needWidth)}, h:${Math.round(needHeight)}}`
      );
    }
  }
  return hints.slice(0, MAX_HINTS);
}

/**
 * Page elements whose page is gone from the design (`missing`, set by the
 * design board's reconcile). They stay on the board as markers; the hint says
 * which, and the op that clears one.
 */
function missingPageHints(spec: WhiteboardSpec): string[] {
  const gone = ownedElements(spec).flatMap(({ element }) =>
    element.kind === "page" && element.missing ? [element] : []
  );
  if (gone.length === 0) return [];
  const named = gone
    .slice(0, 3)
    .map((page) => `${page.id} "${snippet(page.title ?? whiteboardPageName(page.page), 32)}"`)
    .join(", ");
  return [
    `${gone.length} page${gone.length === 1 ? "" : "s"} on the board no longer exist${gone.length === 1 ? "s" : ""} in the design (${named}${gone.length > 3 ? ` +${gone.length - 3}` : ""}) — ` +
      `kept as markers; {op:"remove", id:"${gone[0]!.id}"} clears one`
  ];
}

/** A box this small holds no readable word: under 24 px both ways. */
const TINY_BOX_PX = 24; // @provenance design

/**
 * Most worded items a few pixels big: the model sized the board in some unit
 * of its own (`x:5, y:8, width:4.5,
 * height:1` for every note — 5×1 px boxes, which one text hint answers
 * with `h:3`). One hint per owner, first in the list: per-item hints in px
 * cannot help a model that does not think in px.
 */
function tinyBoxesHint(
  elements: ReadonlyArray<WhiteboardElement>,
  where: string
): string | undefined {
  const worded = elements.filter(
    (element): element is Boxed =>
      element.kind !== "stroke" &&
      WORDED_KINDS.has(element.kind) &&
      Boolean(elementWords(element).trim())
  );
  const tiny = worded.filter(
    (element) => element.box.width < TINY_BOX_PX && element.box.height < TINY_BOX_PX
  );
  if (tiny.length < 3 || tiny.length * 2 < worded.length) return undefined;
  const sample = tiny[0]!;
  return (
    `${tiny.length} of ${worded.length} items ${where} are only a few px (${sample.id} ${Math.round(sample.box.width)}×${Math.round(sample.box.height)}) — ` +
    `x, y, w, h are pixels (a note is about 200×120): resend them in px, or leave them out for automatic layout`
  );
}

/** Kinds that hold words and become a shape on `{op:"update", id, shape}` (`resolveKindChange`). */
const WORDED_KINDS = new Set<WhiteboardElement["kind"]>(["text", "sticky", "card", "shape"]);

/**
 * A flowchart decision drawn as something other than a diamond: an item that
 * two or more differently labeled connectors leave ("ja" / "nein"). Reported
 * with the update that makes it one — the shape the model chose is kept.
 */
function decisionHints(spec: WhiteboardSpec): string[] {
  const exits = new Map<string, Set<string>>();
  for (const connector of spec.connectors ?? []) {
    const label = (connector.labels ?? [])
      .map((item) => item.text.trim())
      .filter(Boolean)
      .join(" ");
    if (connector.from === undefined || !label) continue;
    exits.set(connector.from, (exits.get(connector.from) ?? new Set<string>()).add(label));
  }
  const hints: string[] = [];
  for (const [id, labels] of exits) {
    const element = findOwnedElement(spec, id)?.element;
    if (labels.size < 2 || !element || !WORDED_KINDS.has(element.kind)) continue;
    if (element.kind === "shape" && (element.shape === "diamond" || element.mind)) continue;
    const named = [...labels]
      .slice(0, 3)
      .map((label) => JSON.stringify(snippet(label, 16)))
      .join(", ");
    const drawn = element.kind === "shape" ? element.shape : element.kind;
    hints.push(
      `${id} "${snippet(elementWords(element), 32)}" is a ${drawn} that ${labels.size} labeled connectors leave (${named}) — ` +
        `flowchart decisions are usually diamond: {op:"update", id:"${id}", shape:"diamond"}`
    );
  }
  return hints;
}

type Boxed = Exclude<WhiteboardElement, { kind: "stroke" }>;
type Rect = Boxed["box"];

// Air left between two boxes when the hint proposes a free spot for the second.
// @provenance design
const OVERLAP_GAP = 16;

function intersects(a: Rect, b: Rect): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 4 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 4
  );
}

function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * Items that partly cover each other — what a model otherwise only sees on a
 * screenshot. One item fully inside another (a label on a zone, a note on a
 * lane) is deliberate and not reported, nor are laid-out mind nodes. The hint
 * ends with a move to the first free spot right of / below the other item.
 */
function overlapHint(
  elements: ReadonlyArray<WhiteboardElement>,
  where: string
): string | undefined {
  const boxed = elements.filter(
    (element): element is Boxed =>
      element.kind !== "stroke" && !(element.kind === "shape" && element.shape === "line")
  );
  const pairs: Array<[Boxed, Boxed]> = [];
  for (const [i, a] of boxed.entries()) {
    for (const b of boxed.slice(i + 1)) {
      const bothMind = a.kind === "shape" && a.mind && b.kind === "shape" && b.mind;
      if (
        !bothMind &&
        intersects(a.box, b.box) &&
        !contains(a.box, b.box) &&
        !contains(b.box, a.box)
      )
        pairs.push([a, b]);
    }
  }
  if (pairs.length === 0) return undefined;
  const [a, b] = pairs[0]!;
  const others = boxed.filter((element) => element !== b).map((element) => element.box);
  const candidates = [
    { x: a.box.x + a.box.width + OVERLAP_GAP, y: b.box.y },
    { x: b.box.x, y: a.box.y + a.box.height + OVERLAP_GAP },
    { x: a.box.x - b.box.width - OVERLAP_GAP, y: b.box.y },
    { x: b.box.x, y: a.box.y - b.box.height - OVERLAP_GAP }
  ].filter((spot) => spot.x >= 0 && spot.y >= 0);
  const spot =
    candidates.find(
      (candidate) => !others.some((box) => intersects({ ...b.box, ...candidate }, box))
    ) ?? candidates[0];
  const listed = pairs
    .slice(0, 3)
    .map(([p, q]) => `${p.id}×${q.id}`)
    .join(", ");
  const more = pairs.length > 3 ? ` +${pairs.length - 3} more` : "";
  return (
    `${pairs.length} overlapping pair${pairs.length === 1 ? "" : "s"} ${where} (${listed}${more})` +
    (spot
      ? ` → e.g. {op:"move", id:"${b.id}", x:${Math.round(spot.x)}, y:${Math.round(spot.y)}}`
      : "")
  );
}

/** Spec lint in the artifact QA report shape; hints are `info`, never blockers. */
export function whiteboardQualityReport(spec: WhiteboardSpec): ArtifactQualityReport {
  const hints = whiteboardHints(spec);
  const elements = ownedElements(spec).length;
  const checks: ArtifactQualityCheck[] = [
    {
      id: "renderer-markup",
      label: "Renderer-owned markup",
      status: "pass",
      message: "HTML, theme, and layout CSS come from the whiteboard renderer."
    },
    ...hints.map((hint, index) => ({
      id: `layout-hint-${index + 1}`,
      label: "Layout hint",
      status: "info" as const,
      message: hint
    }))
  ];
  return {
    kind: "whiteboard-spec",
    generatedAt: new Date().toISOString(),
    score: 100,
    summary:
      `${spec.frames.length} frame${spec.frames.length === 1 ? "" : "s"}, ${elements} element${elements === 1 ? "" : "s"}` +
      (hints.length > 0 ? ` · ${hints.length} layout hint${hints.length === 1 ? "" : "s"}` : ""),
    checks
  };
}

function describeElement(element: WhiteboardElement): string {
  if (element.kind === "stroke") {
    const first = element.points[0];
    return `${element.id} stroke ${element.points.length} pts from ${Math.round(first?.x ?? 0)},${Math.round(first?.y ?? 0)}`;
  }
  const { x, y, width, height } = element.box;
  const at =
    `@${Math.round(x)},${Math.round(y)} ${Math.round(width)}×${Math.round(height)}` +
    (element.rotation ? ` ↻${element.rotation}°` : "") +
    (element.group ? ` group ${element.group}` : "") +
    (element.locked ? " locked" : "");
  switch (element.kind) {
    case "text":
      // Letters in a color other than default ink say so: green ink is not a green note.
      return (
        `${element.id} text "${snippet(contentText(element.content))}" ${at} size ${element.fontSize}` +
        (element.color !== WHITEBOARD_DEFAULT_TEXT_COLOR ? ` ink ${element.color}` : "")
      );
    case "sticky":
      return `${element.id} sticky "${snippet(contentText(element.content))}" ${at} ${element.color}`;
    case "image":
      return `${element.id} image ${at}${element.alt ? ` "${snippet(element.alt)}"` : ""}`;
    case "shape":
      return `${element.id} ${element.mind ? "mind " : ""}${element.shape}${element.content ? ` "${snippet(contentText(element.content))}"` : ""} ${at} fill ${element.fill}`;
    case "table":
      return `${element.id} table ${element.rows.length}×${element.rows[0]?.length ?? 0} "${snippet(element.rows.flat().filter(Boolean).join(" · "))}" ${at}`;
    case "card":
      return `${element.id} card "${snippet(element.title)}"${element.assignee ? ` @${element.assignee}` : ""}${element.due ? ` due ${element.due}` : ""} ${at}`;
    case "emoji":
      return `${element.id} emoji ${element.emoji} ${at}`;
    case "page":
      return (
        `${element.id} page "${snippet(element.title ?? whiteboardPageName(element.page))}" ${element.page}` +
        `${element.device ? ` ${element.device}` : ""}${element.missing ? " MISSING" : ""} ${at}`
      );
  }
}

function describeWithVotes(spec: WhiteboardSpec, element: WhiteboardElement): string {
  const votes = spec.votes?.[element.id];
  return `${describeElement(element)}${votes ? ` · ${votes} vote${votes === 1 ? "" : "s"}` : ""}`;
}

/**
 * The board as the model should read it: ids, names, positions, and short
 * text — enough to target ops, a fraction of the spec JSON.
 */
export function outlineWhiteboard(spec: WhiteboardSpec, maxChars = 6_000): string {
  const lines = [
    `board "${spec.title}" ${spec.board.color} · ${spec.frames.length} frame${spec.frames.length === 1 ? "" : "s"}`
  ];
  for (const frame of spec.frames) {
    const { x, y, width, height } = frame.box;
    lines.push(
      `frame ${frame.id} "${frame.name}" @${Math.round(x)},${Math.round(y)} ${Math.round(width)}×${Math.round(height)}` +
        (frame.hidden ? " (hidden)" : "") +
        (frame.notes ? ` · notes: ${snippet(frame.notes, 60)}` : "")
    );
    for (const element of frame.elements) lines.push(`  ${describeWithVotes(spec, element)}`);
  }
  if ((spec.elements ?? []).length > 0) {
    lines.push("board items (no frame, board coordinates)");
    for (const element of spec.elements ?? []) lines.push(`  ${describeWithVotes(spec, element)}`);
  }
  const end = (id: string | undefined, point: { x: number; y: number } | undefined) =>
    id ?? `(${Math.round(point?.x ?? 0)},${Math.round(point?.y ?? 0)})`;
  for (const connector of spec.connectors ?? []) {
    const arrow = connector.style === "both" ? "↔" : connector.style === "arrow" ? "→" : "—";
    lines.push(
      `connector ${connector.id} ${end(connector.from, connector.fromPoint)} ${arrow} ${end(connector.to, connector.toPoint)}` +
        (connector.shape ? ` ${connector.shape}` : "") +
        (connector.labels ?? []).map((label) => ` "${snippet(label.text)}"`).join("") +
        (connector.waypoints
          ? ` ${connector.waypoints.length} bend${connector.waypoints.length === 1 ? "" : "s"}`
          : "")
    );
  }
  for (const comment of (spec.comments ?? []).filter((item) => !item.resolved)) {
    const on = comment.anchor.elementId ?? comment.anchor.frameId ?? "board";
    lines.push(`comment ${comment.id} (${comment.author}) on ${on}: ${snippet(comment.text, 80)}`);
  }
  let out = "";
  for (const line of lines) {
    if (out.length + line.length + 1 > maxChars) {
      out += "… (outline truncated)";
      break;
    }
    out += `${line}\n`;
  }
  return out.trimEnd();
}
