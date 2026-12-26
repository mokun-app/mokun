/**
 * Whiteboard connector normalization: ends that name an item or a board point,
 * labels, waypoints and style. Browser-safe: the editor core bundles this module.
 */

import { assignId, clampNumber, coerceId, truncateText } from "./whiteboard-spec-values.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardConnector,
  type WhiteboardConnectorLabel,
  type WhiteboardConnectorShape,
  type WhiteboardConnectorSide,
  type WhiteboardPoint
} from "./whiteboard-spec-types.js";
import { normalizeWhiteboardColor } from "./whiteboard-colors.js";
import { isRecord } from "../utils/unknown-record.js";

/**
 * Labels along a connector: `labels: [{text, at}]`, or the legacy single
 * `label` (placed halfway). Empty texts drop; `at` clamps to 0..1.
 */
function connectorLabels(entry: Record<string, unknown>): WhiteboardConnectorLabel[] {
  const raw: unknown[] = Array.isArray(entry.labels)
    ? entry.labels
    : typeof entry.label === "string"
      ? [{ text: entry.label, at: 0.5 }]
      : [];
  const out: WhiteboardConnectorLabel[] = [];
  for (const item of raw) {
    const value = typeof item === "string" ? { text: item } : isRecord(item) ? item : undefined;
    const text = value
      ? truncateText(value.text, WHITEBOARD_LIMITS.connectorLabelChars).trim()
      : "";
    if (!text) continue;
    const at =
      typeof value?.at === "number" && Number.isFinite(value.at)
        ? Math.round(Math.max(0, Math.min(1, value.at)) * 1000) / 1000
        : 0.5;
    out.push({ text, at });
    if (out.length >= WHITEBOARD_LIMITS.connectorLabels) break;
  }
  return out;
}

/** A free connector end: finite `{x, y}` in board pixels (clamped). */
export function readConnectorPoint(value: unknown): WhiteboardPoint | undefined {
  if (!isRecord(value) || typeof value.id === "string") return undefined;
  const x = typeof value.x === "number" && Number.isFinite(value.x) ? value.x : undefined;
  const y = typeof value.y === "number" && Number.isFinite(value.y) ? value.y : undefined;
  if (x === undefined || y === undefined) return undefined;
  const clamp = (n: number) =>
    Math.round(
      clampNumber(n, WHITEBOARD_LIMITS.coordinateMin, WHITEBOARD_LIMITS.coordinateMax, 0) * 100
    ) / 100;
  return { x: clamp(x), y: clamp(y) };
}

/** A reference to an item: its id as text or as `{id}`. */
export function refId(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  if (isRecord(value) && typeof value.id === "string" && value.id.trim())
    return value.id.trim().slice(0, 120);
  return undefined;
}

function connectorStyle(value: unknown): WhiteboardConnector["style"] {
  if (value === "line" || value === "none") return "line";
  if (value === "both" || value === "double") return "both";
  return "arrow";
}

/** Local models say "orthogonal" or "curve"; unknown shapes fall back to the default. */
function connectorShape(value: unknown): WhiteboardConnectorShape | undefined {
  switch (typeof value === "string" ? value.trim().toLowerCase() : "") {
    case "curved":
    case "curve":
    case "bezier":
      return "curved";
    case "elbow":
    case "orthogonal":
    case "step":
    case "angled":
      return "elbow";
    case "straight":
    case "direct":
      return "straight";
    default:
      return undefined;
  }
}

function connectorSide(value: unknown): WhiteboardConnectorSide | undefined {
  return value === "top" || value === "right" || value === "bottom" || value === "left"
    ? value
    : undefined;
}

/** How an end the model sent reads back in an error. */
function describeEnd(value: unknown): string {
  if (value === undefined) return "nothing";
  return typeof value === "string"
    ? `"${value.slice(0, 60)}"`
    : (JSON.stringify(value)?.slice(0, 60) ?? "");
}

/** Labels, bends, look, anchor and derived mark of a connector whose ends are settled. */
function connectorAttributes(
  entry: Record<string, unknown>,
  from: string | undefined,
  to: string | undefined
): Omit<WhiteboardConnector, "id" | "from" | "to" | "fromPoint" | "toPoint"> {
  const labels = connectorLabels(entry);
  const waypoints = (Array.isArray(entry.waypoints) ? entry.waypoints : [])
    .slice(0, WHITEBOARD_LIMITS.waypoints)
    .flatMap((point) => {
      const at = readConnectorPoint(point);
      return at ? [at] : [];
    });
  const shape = connectorShape(entry.shape);
  const fromSide = connectorSide(entry.fromSide);
  const toSide = connectorSide(entry.toSide);
  const width =
    typeof entry.width === "number" && Number.isFinite(entry.width)
      ? Math.round(
          clampNumber(
            entry.width,
            WHITEBOARD_LIMITS.connectorWidthMin,
            WHITEBOARD_LIMITS.connectorWidthMax,
            2
          ) * 2
        ) / 2
      : undefined;
  const anchor =
    from && to && typeof entry.anchor === "string"
      ? entry.anchor.trim().slice(0, WHITEBOARD_LIMITS.anchorChars)
      : "";
  return {
    ...(labels.length > 0 ? { labels } : {}),
    ...(waypoints.length > 0 ? { waypoints } : {}),
    color: normalizeWhiteboardColor(entry.color, "#5f6b7a", "ink"),
    style: connectorStyle(entry.style),
    ...(shape && shape !== "curved" ? { shape } : {}),
    ...(fromSide && from ? { fromSide } : {}),
    ...(toSide && to ? { toSide } : {}),
    ...(width !== undefined && width !== 2 ? { width } : {}),
    ...(entry.dash === true || entry.style === "dashed" ? { dash: true } : {}),
    ...(anchor ? { anchor } : {}),
    ...(entry.derived === true && from && to ? { derived: true as const } : {})
  };
}

/**
 * Connectors whose ends each name an existing item (`resolve`: id, frame name,
 * or exact text — see whiteboard-refs.ts) or are a free board point; at most
 * one connector per ordered pair of items. What cannot be kept is reported in
 * `rejected` — it is not on the board, and the model must hear that.
 */
export function normalizeConnectors(
  value: unknown,
  resolve: (ref: unknown) => string | undefined,
  rejected: string[]
): WhiteboardConnector[] {
  if (!Array.isArray(value)) return [];
  const out: WhiteboardConnector[] = [];
  const seen = new Set<string>();
  const seenIds = new Set<string>();
  for (const [index, entry] of value.entries()) {
    if (!isRecord(entry)) continue;
    const from = resolve(refId(entry.from));
    const to = resolve(refId(entry.to));
    const fromPoint = from
      ? undefined
      : (readConnectorPoint(entry.fromPoint) ?? readConnectorPoint(entry.from));
    const toPoint = to
      ? undefined
      : (readConnectorPoint(entry.toPoint) ?? readConnectorPoint(entry.to));
    const ends = `${describeEnd(entry.from ?? entry.fromPoint)} → ${describeEnd(entry.to ?? entry.toPoint)}`;
    if ((!from && !fromPoint) || (!to && !toPoint)) {
      rejected.push(
        `connector ${index + 1} (${ends}): each end must name an item on the board (id, frame name, or exact text) or be a board point {x, y}`
      );
      continue;
    }
    if (from !== undefined && from === to) {
      rejected.push(`connector ${index + 1} (${ends}): both ends are the same item`);
      continue;
    }
    if (from && to) {
      const pair = `${from}→${to}`;
      if (seen.has(pair)) {
        rejected.push(
          `connector ${index + 1} (${ends}): one connector per pair — ${from} → ${to} is already joined; change that one`
        );
        continue;
      }
      seen.add(pair);
    }
    let id = coerceId(entry.id, "cn");
    if (seenIds.has(id)) id = assignId("cn");
    seenIds.add(id);
    out.push({
      id,
      ...(from ? { from } : { fromPoint: fromPoint! }),
      ...(to ? { to } : { toPoint: toPoint! }),
      ...connectorAttributes(entry, from, to)
    });
  }
  return out;
}
