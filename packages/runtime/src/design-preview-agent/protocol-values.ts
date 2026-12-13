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
