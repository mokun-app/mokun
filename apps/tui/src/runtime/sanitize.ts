/**
 * Everything the runtime sends can carry model, tool, file or MCP text. A terminal obeys escape
 * sequences inside it (clipboard writes, cursor moves that repaint a permission prompt), so the
 * whole wire is cleaned here, once, before any view sees it.
 */

// CSI, OSC (BEL or ST terminated), other string sequences, then any two-byte escape.
const ESCAPE_SEQUENCE =
  /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[P_^X][^\u001b]*(?:\u001b\\)?|[ -/]*[0-~])/g;
// C0 (except newline and tab), DEL, C1, and the bidi overrides that reorder what is shown.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export function cleanText(text: string): string {
  return text.replace(ESCAPE_SEQUENCE, "").replace(CONTROL, "").replace(/\t/g, "  ");
}

export function cleanDeep<T>(value: T): T {
  if (typeof value === "string") return cleanText(value) as T;
  if (Array.isArray(value)) return value.map((item: unknown) => cleanDeep(item)) as T;
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) out[key] = cleanDeep(item);
  return out as T;
}
