/**
 * `@file` references in the composer — Swift `ChatInputViewModel`
 * (`handleTextChange` / `acceptSuggestion`): an `@` or a `#` opens the file
 * popup, the characters up to the caret are the query, whitespace closes it,
 * and accepting replaces `@query…` / `#query…` (up to the next space/newline)
 * with `@<path> ` — the reference keeps its one canonical spelling. Ranking is runtime-owned (`searchWorkspaceFiles`); this module
 * only finds the active token and splices the accepted path.
 */

export interface FileMentionToken {
  /** Index of the `#` or `@` in the draft. */
  start: number;
  /** Which character opened it. */
  trigger: "#" | "@";
  /** Text between the trigger and the caret. */
  query: string;
}

export interface FileMentionOptions {
  /**
   * The draft opens with `@` and an agent handle completes it: that first `@` belongs to the agent
   * palette (`agent-mention.ts`), a `@` anywhere else in the draft is a file.
   */
  leadingAtIsAgent?: boolean;
}

const WHITESPACE = /\s/;

/**
 * The `#` or `@` token the caret sits in, or null. The trigger must start a
 * word (draft start or after whitespace) so `C#`, `issue#12` or `ana@example.com`
 * never open the popup; any whitespace between it and the caret closes it.
 */
export function activeFileMention(
  text: string,
  caret: number,
  options: FileMentionOptions = {}
): FileMentionToken | null {
  const end = Math.max(0, Math.min(caret, text.length));
  for (let index = end - 1; index >= 0; index -= 1) {
    const ch = text[index] ?? "";
    if (WHITESPACE.test(ch)) return null;
    if (ch !== "#" && ch !== "@") continue;
    const before = index === 0 ? "" : (text[index - 1] ?? "");
    if (before !== "" && !WHITESPACE.test(before)) return null;
    if (ch === "@" && index === 0 && options.leadingAtIsAgent) return null;
    return { start: index, trigger: ch, query: text.slice(index + 1, end) };
  }
  return null;
}

/**
 * The reference text of a path: `@path`, or `@"path"` when the path has
 * whitespace (the composer-highlight rule). A path holding a `"` or a newline
 * cannot be quoted and stays in the plain form.
 */
export function fileReferenceToken(path: string): string {
  return WHITESPACE.test(path) && !/["\n]/.test(path) ? `@"${path}"` : `@${path}`;
}

/** Replaces the active `#` / `@` token with `@<path> ` and returns the next caret. */
export function applyFileMention(
  text: string,
  token: FileMentionToken,
  path: string
): { text: string; caret: number } {
  let end = token.start + 1;
  while (end < text.length && text[end] !== " " && text[end] !== "\n") end += 1;
  const inserted = `${fileReferenceToken(path)} `;
  // Keep a single separator when the token already ended at a space.
  const tail = text.slice(end).startsWith(" ") ? text.slice(end + 1) : text.slice(end);
  return {
    text: text.slice(0, token.start) + inserted + tail,
    caret: token.start + inserted.length
  };
}

/** The draft with a trigger at its end. A leading `@` lists the agents first, so an empty draft takes `#`. */
export function draftOpeningFiles(draft: string): string {
  if (draft === "") return "#";
  return `${draft}${/\s$/.test(draft) ? "" : " "}@`;
}

/** Dimmed parent (`src/app/`) + emphasized file name, like Swift `FileSuggestion`. */
export function splitMentionPath(path: string): { parent: string; name: string } {
  const slash = path.lastIndexOf("/");
  return slash < 0
    ? { parent: "", name: path }
    : { parent: path.slice(0, slash + 1), name: path.slice(slash + 1) };
}
