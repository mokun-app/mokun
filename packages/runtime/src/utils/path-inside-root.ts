import path from "node:path";

/** True when `target` is `root` or lies beneath it (both absolute, same resolution). */
export function isPathInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  if (rel === "") return true;
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}
