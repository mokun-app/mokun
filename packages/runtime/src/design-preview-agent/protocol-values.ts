/** The shared shapes and tolerant readers of the preview wire: what a page can forge is read through these. */

export interface DesignPreviewPoint {
  x: number;
  y: number;
}

export interface DesignPreviewSize {
  width: number;
  height: number;
}

export interface DesignPreviewRect extends DesignPreviewPoint, DesignPreviewSize {}

export type Loose = Record<string, unknown>;

export function record(value: unknown): Loose | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Loose)
    : null;
}

export function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function point(value: unknown): DesignPreviewPoint | null {
  const raw = record(value);
  const x = finite(raw?.x);
  const y = finite(raw?.y);
  return x === null || y === null ? null : { x, y };
}

export function size(value: unknown): DesignPreviewSize | null {
  const raw = record(value);
  const width = finite(raw?.width);
  const height = finite(raw?.height);
  return width === null || height === null ? null : { width, height };
}

export function rect(value: unknown): DesignPreviewRect | null {
  const at = point(value);
  const extent = size(value);
  return at && extent ? { ...at, ...extent } : null;
}

/** A message posted as a JSON string or as an object (WebKit passes either). */
export function messageRecord(raw: unknown): Loose | null {
  if (typeof raw === "string") {
    try {
      return record(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return record(raw);
}

/**
 * The longest text either side sends for an inline edit (one element's own text).
 * @provenance contract
 */
export const TEXT_LIMIT = 20_000;

/**
 * Own text nodes of one line the agent reports or the host sends back.
 * @provenance cap
 */
const RUNS_LIMIT = 200;

/** The own text nodes of an inline-markup line, when `value` is a non-empty list of strings within the size limits. */
export function runsOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > RUNS_LIMIT) return null;
  const runs = value.filter((run): run is string => typeof run === "string");
  return runs.length === value.length && runs.join("").length <= TEXT_LIMIT ? runs : null;
}

/** A share of a whole (0-1), clamped; null when `value` is no number. */
export function shareOf(value: unknown): number | null {
  const share = finite(value);
  return share === null ? null : Math.min(1, Math.max(0, share));
}
