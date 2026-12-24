/**
 * Connector edits on a live board — the `connect` / `disconnect` ops and
 * `connectors` in a merged spec. `connect` is an UPSERT with patch
 * semantics: it finds the connector by `id`, else by the same ends, and only
 * the fields the model sent overwrite (bends, sides, labels, weight, and dash
 * it did not name are kept). `disconnect` deletes only a connector it can
 * name exactly; ends that do not resolve are an error, never a wildcard.
 * Browser-safe (the editor core bundles whiteboard-edit).
 */

import { normalizeConnectors, readConnectorPoint } from "./whiteboard-spec-connectors.js";
import { WHITEBOARD_LIMITS } from "./whiteboard-spec.js";
import type {
  WhiteboardConnector,
  WhiteboardPoint,
  WhiteboardSpec
} from "./whiteboard-spec-types.js";

type Raw = Record<string, unknown>;
type Resolve = (ref: unknown) => string | undefined;
type End = { id: string } | { point: WhiteboardPoint };

function idOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function samePoint(a: WhiteboardPoint | undefined, b: WhiteboardPoint | undefined): boolean {
  return a !== undefined && b !== undefined && a.x === b.x && a.y === b.y;
}

function endMatches(connector: WhiteboardConnector, side: "from" | "to", end: End): boolean {
  return "id" in end
    ? connector[side] === end.id
    : samePoint(side === "from" ? connector.fromPoint : connector.toPoint, end.point);
}

function endsOf(connector: WhiteboardConnector): { from: End; to: End } {
  return {
    from: connector.from !== undefined ? { id: connector.from } : { point: connector.fromPoint! },
    to: connector.to !== undefined ? { id: connector.to } : { point: connector.toPoint! }
  };
}

function sameEnds(a: WhiteboardConnector, b: WhiteboardConnector): boolean {
  const ends = endsOf(b);
  return endMatches(a, "from", ends.from) && endMatches(a, "to", ends.to);
}

/** An end as sent: a reference (id / frame name / exact text / {id}) or a board point. */
function resolveEnd(value: unknown, point: unknown, resolve: Resolve): End | undefined {
  const ref =
    typeof value === "string"
      ? value
      : value !== null && typeof value === "object" && typeof (value as Raw).id === "string"
        ? (value as Raw).id
        : undefined;
  if (ref !== undefined) {
    const id = resolve(ref);
    return id ? { id } : undefined;
  }
  const at = readConnectorPoint(value) ?? readConnectorPoint(point);
  return at ? { point: at } : undefined;
}

/** The saved connector with the fields the model sent laid over it. */
function patchInput(previous: WhiteboardConnector, value: Raw, resolve: Resolve): Raw {
  const merged: Raw = { ...previous };
  for (const [key, entry] of Object.entries(value)) if (entry !== undefined) merged[key] = entry;
  const ends = endsOf(previous);
  for (const side of ["from", "to"] as const) {
    const point = `${side}Point` as const;
    const sideKey = `${side}Side` as const;
    if (value[side] === undefined && value[point] === undefined) continue;
    const sent = resolveEnd(value[side], value[point], resolve);
    if (sent && endMatches(previous, side, sent)) {
      // The same end re-sent: it keeps its form and its pinned side.
      delete merged[side];
      delete merged[point];
      Object.assign(
        merged,
        "id" in ends[side] ? { [side]: ends[side].id } : { [point]: ends[side].point }
      );
      continue;
    }
    // A new end replaces the old one in whichever form it had.
    if (value[side] === undefined) delete merged[side];
    if (value[point] === undefined) delete merged[point];
    if (value[sideKey] === undefined) delete merged[sideKey];
  }
  // Touched by a model or a user, a derived flow is theirs from now on.
  if (value.derived !== true) delete merged.derived;
  // The legacy single `label` replaces the list it would otherwise lose to.
  if (value.label !== undefined && value.labels === undefined) delete merged.labels;
  return merged;
}

function normalizeOne(
  value: Raw,
  resolve: Resolve,
  reasons: string[]
): WhiteboardConnector | undefined {
  return normalizeConnectors([value], resolve, reasons)[0];
}

/** Add or update one connector; returns an error for the model, or undefined. */
export function upsertConnector(
  spec: WhiteboardSpec,
  value: Raw,
  resolve: Resolve
): string | undefined {
  const list = spec.connectors ?? [];
  const id = idOf(value.id);
  let at = id ? list.findIndex((item) => item.id === id) : -1;
  if (at < 0) {
    const probe = normalizeOne(value, resolve, []);
    if (probe) at = list.findIndex((item) => sameEnds(item, probe));
  }
  const previous = at >= 0 ? list[at] : undefined;
  const reasons: string[] = [];
  const connector = normalizeOne(
    previous ? patchInput(previous, value, resolve) : value,
    resolve,
    reasons
  );
  if (!connector)
    return `connect: ${reasons.map((reason) => reason.replace(/^connector 1 /, "")).join("; ")}`;
  if (previous) connector.id = previous.id;
  const clash =
    connector.from !== undefined && connector.to !== undefined
      ? list.find(
          (item, index) => index !== at && item.from === connector.from && item.to === connector.to
        )
      : undefined;
  if (clash)
    return `connect: "${clash.id}" already joins ${connector.from} → ${connector.to} — change that connector`;
  if (previous) {
    list[at] = connector;
  } else {
    if (list.length >= WHITEBOARD_LIMITS.connectors) {
      return `connect: the board already has ${WHITEBOARD_LIMITS.connectors} connectors — remove one first`;
    }
    list.push(connector);
  }
  spec.connectors = list;
  return undefined;
}

/** Remove one connector by id, or by ends that each name something; returns an error, or undefined. */
export function removeConnector(
  spec: WhiteboardSpec,
  value: Raw,
  resolve: Resolve
): string | undefined {
  const list = spec.connectors ?? [];
  const id = idOf(value.id);
  let match: (item: WhiteboardConnector) => boolean;
  if (id) {
    match = (item) => item.id === id;
  } else {
    const from = resolveEnd(value.from, value.fromPoint, resolve);
    const to = resolveEnd(value.to, value.toPoint, resolve);
    if (!from || !to) {
      const missing = [
        !from ? `from ${JSON.stringify(value.from ?? null)}` : "",
        !to ? `to ${JSON.stringify(value.to ?? null)}` : ""
      ].filter(Boolean);
      return `disconnect: ${missing.join(" and ")} matches nothing on the board — use the connector id from the board outline`;
    }
    match = (item) => endMatches(item, "from", from) && endMatches(item, "to", to);
  }
  const next = list.filter((item) => !match(item));
  if (next.length === list.length) return `disconnect: no such connector${id ? ` "${id}"` : ""}`;
  spec.connectors = next;
  return undefined;
}
