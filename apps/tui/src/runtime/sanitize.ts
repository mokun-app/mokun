/**
 * Everything the runtime sends can carry model, tool, file or MCP text. A terminal obeys escape
 * sequences inside it (clipboard writes, cursor moves that repaint a permission prompt), so what
 * is shown is a cleaned copy. The wire itself stays untouched: a value that goes back to the
 * runtime or into a file is taken from `original`.
 */

// CSI, OSC (BEL or ST terminated), other string sequences, then any two-byte escape.
const ESCAPE_SEQUENCE =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[P_^X][^\u001b]*(?:\u001b\\)?|[ -/]*[0-~])/g;
// C0 (except newline and tab), DEL, C1, and the bidi overrides that reorder what is shown.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export function cleanText(text: string): string {
  return text.replace(ESCAPE_SEQUENCE, "").replace(CONTROL, "").replace(/\t/g, "  ");
}

// By object identity: an unchanged part of the store is cleaned once, however often it is drawn.
const shown = new WeakMap<object, unknown>();
const sources = new WeakMap<object, object>();

function isPlain(value: object): boolean {
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function cleanEntries(value: object): unknown {
  let changed = false;
  const clean = (item: unknown): unknown => {
    const next = forDisplay(item);
    if (next !== item) changed = true;
    return next;
  };
  const copy = Array.isArray(value)
    ? value.map(clean)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)]));
  return changed ? copy : value;
}

/** The copy to draw; the value itself when there is nothing to clean. */
export function forDisplay<T>(value: T): T {
  if (typeof value === "string") return cleanText(value) as T;
  if (value === null || typeof value !== "object") return value;
  if (!Array.isArray(value) && !isPlain(value)) return value;
  const object = value as object;
  if (shown.has(object)) return shown.get(object) as T;
  const copy = cleanEntries(object);
  shown.set(object, copy);
  if (copy !== object) sources.set(copy as object, object);
  return copy as T;
}

/** The value as the runtime sent it, for a display copy (or any part of one). */
export function original<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  return (sources.get(value as object) as T | undefined) ?? value;
}
