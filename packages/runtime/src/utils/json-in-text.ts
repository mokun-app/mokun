/** JSON that stands in a longer text, with other words after it. */

/** Extract a JSON object/array starting at `start`, or null if unbalanced. */
export function takeJsonValue(text: string, start: number): { raw: string; end: number } | null {
  const open = text[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        return { raw: text.slice(start, i + 1), end: i + 1 };
      }
    }
  }
  return null;
}

/**
 * The JSON object or array a tool result starts with, without what the tool wrote after it (a
 * screenshot's note and its image marker); the text as it is when it starts with no complete one.
 */
export function leadingJsonText(content: string): string {
  return takeJsonValue(content.trimStart(), 0)?.raw ?? content;
}
