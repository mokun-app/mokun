/**
 * Keyboard moves of the provider list (one Tab stop, arrows inside): the index
 * a key lands on, and the type-ahead that jumps to a name. Pure.
 */

/** Typed letters join one search while the gap between them stays below this. @provenance design */
export const TYPE_AHEAD_RESET_MS = 700;

/** The index an arrow / Home / End key moves to; null for any other key. */
export function nextListIndex(key: string, current: number, length: number): number | null {
  if (length === 0) return null;
  switch (key) {
    case "ArrowDown":
      return Math.min(current + 1, length - 1);
    case "ArrowUp":
      return Math.max(current - 1, 0);
    case "Home":
      return 0;
    case "End":
      return length - 1;
    default:
      return null;
  }
}

/** Whether a key press extends a type-ahead search: one printable character, no shortcut modifier. */
export function isTypeAheadKey(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): boolean {
  return [...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * The row a typed prefix names, searching forward from the current one (so the same
 * letter pressed again steps to the next name with it) and wrapping.
 */
export function typeAheadIndex(
  labels: ReadonlyArray<string>,
  typed: string,
  current: number
): number | null {
  const needle = typed.toLocaleLowerCase();
  if (needle.length === 0 || labels.length === 0) return null;
  const repeated = [...needle].every((char) => char === needle[0]);
  const prefix = repeated ? needle[0]! : needle;
  const start = repeated ? current + 1 : Math.max(current, 0);
  for (let step = 0; step < labels.length; step += 1) {
    const index = (start + step) % labels.length;
    if (labels[index]!.toLocaleLowerCase().startsWith(prefix)) return index;
  }
  return null;
}
