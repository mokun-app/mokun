import fs from "node:fs";
import path from "node:path";

/**
 * Copy a project's own files: regular files and folders with their timestamps,
 * nothing else. A FIFO, socket or device would hang or fail the copy, so it is
 * skipped. A symlink is kept only when it points into the tree being copied
 * (`remap` knows where that lands in the copy); one that points elsewhere
 * would keep reaching the original or the user's disk, so it is dropped.
 */

export type PathRemap = (absoluteSourcePath: string) => string | null;

/** Where a source path lands in the copy, by the longest matching source prefix. */
export function prefixRemap(pairs: ReadonlyArray<readonly [from: string, to: string]>): PathRemap {
  const ordered = [...pairs].sort((a, b) => b[0].length - a[0].length);
  return (abs) => {
    for (const [from, to] of ordered) {
      if (abs === from) return to;
      if (abs.startsWith(from + path.sep)) return path.join(to, abs.slice(from.length + 1));
    }
    return null;
  };
}

function copyLink(from: string, to: string, remap: PathRemap): void {
  const raw = fs.readlinkSync(from);
  const mapped = remap(path.resolve(path.dirname(from), raw));
  // The copy is built in staging and moved: a relative link is laid out for its final place.
  const home = remap(from);
  if (mapped === null || home === null) return;
  fs.symlinkSync(path.isAbsolute(raw) ? mapped : path.relative(path.dirname(home), mapped), to);
}

export function copyProjectTree(from: string, to: string, remap: PathRemap): void {
  const stat = fs.lstatSync(from);
  if (stat.isSymbolicLink()) {
    copyLink(from, to, remap);
  } else if (stat.isDirectory()) {
    fs.mkdirSync(to, { recursive: true });
    for (const name of fs.readdirSync(from)) {
      copyProjectTree(path.join(from, name), path.join(to, name), remap);
    }
    fs.utimesSync(to, stat.atime, stat.mtime);
  } else if (stat.isFile()) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    fs.utimesSync(to, stat.atime, stat.mtime);
  }
}
