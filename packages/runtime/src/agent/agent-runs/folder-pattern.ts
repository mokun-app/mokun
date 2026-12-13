import picomatch from "picomatch";

/**
 * Which files of a watched folder a folder trigger takes, judged on the path
 * relative to the folder. A pattern without a slash matches the file name at
 * any depth; hidden files and folders are never taken (partial downloads,
 * `.DS_Store`); names compare case-insensitively because the folders are the
 * user's own. Extglobs (`+(…)`, `@(…)`) are plain text: a drafted pattern may
 * come from the model, and picomatch's repeated extglobs backtrack
 * exponentially on a crafted file name.
 */
export function folderTriggerMatcher(trigger: {
  pattern?: string;
  recursive?: boolean;
}): (relativePath: string) => boolean {
  const pattern = trigger.pattern?.trim() || "*";
  const matches = picomatch(pattern, { nocase: true, dot: false, noext: true });
  const byName = !pattern.includes("/");
  return (relativePath) => {
    const posix = relativePath.replace(/\\/g, "/");
    const segments = posix.split("/");
    if (segments.some((segment) => segment.startsWith("."))) return false;
    if (trigger.recursive !== true && segments.length > 1) return false;
    return matches(byName ? segments[segments.length - 1]! : posix);
  };
}
