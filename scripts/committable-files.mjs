import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

/**
 * What a commit of this checkout could contain: tracked files plus untracked
 * files git does not ignore. Repository-relative paths of regular files that are
 * on disk.
 */
export function committableFiles(root) {
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }
  );
  // A conflicted path is listed once per index stage.
  return [...new Set(listed.split("\0"))].filter(
    (rel) => rel && statSync(path.join(root, rel), { throwIfNoEntry: false })?.isFile()
  );
}
