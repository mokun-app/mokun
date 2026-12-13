/**
 * Literal string plane — apply model/user text without JS metacharacters.
 *
 * Two classic footguns share one mechanism:
 * 1. `String.prototype.replace(string, string)` interprets `$`, `$'`, `$&`, `$1`…
 *    in the replacement (broke `fillText('$', …)` in workspace_replace).
 * 2. `new RegExp(\`…${user}…\`)` without escaping treats `. * ( )` as syntax.
 *
 * Any tool that inserts model/user text into a buffer or builds a RegExp from
 * it must go through these helpers (or slice/splice/full-write).
 */

/** Escape a string for safe interpolation into `new RegExp(...)`. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Literal substring replace. Never use String.prototype.replace(string, string)
 * when the replacement may contain `$`.
 */
export function replaceLiteral(
  content: string,
  oldText: string,
  newText: string,
  replaceAll = false
): string {
  if (!oldText) return content;
  if (replaceAll) return content.split(oldText).join(newText);
  const idx = content.indexOf(oldText);
  if (idx < 0) return content;
  return content.slice(0, idx) + newText + content.slice(idx + oldText.length);
}
