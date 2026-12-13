/** Which file rows of the review sheet are expanded: pure state helpers. */

/** One changed file expands on open; several start collapsed. */
export function defaultExpandedPaths(paths: readonly string[]): Set<string> {
  return paths.length === 1 ? new Set(paths) : new Set();
}

export function toggleExpandedPath(expanded: ReadonlySet<string>, path: string): Set<string> {
  const next = new Set(expanded);
  if (!next.delete(path)) next.add(path);
  return next;
}

/** True when every expandable path is open (an empty list counts as not all open). */
export function allExpanded(paths: readonly string[], expanded: ReadonlySet<string>): boolean {
  return paths.length > 0 && paths.every((path) => expanded.has(path));
}

/** The header toggle: collapse when everything is open, expand all otherwise. */
export function toggleAllExpanded(
  paths: readonly string[],
  expanded: ReadonlySet<string>
): Set<string> {
  return allExpanded(paths, expanded) ? new Set() : new Set(paths);
}

/** Splits a path into its file name and the directory shown dimmed beside it. */
export function splitChangedPath(path: string): { name: string; directory: string } {
  const normalized = path.replace(/\\/g, "/");
  const cut = normalized.lastIndexOf("/");
  return cut < 0
    ? { name: normalized, directory: "" }
    : { name: normalized.slice(cut + 1), directory: normalized.slice(0, cut) };
}
