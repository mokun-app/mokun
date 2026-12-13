/**
 * Pictures a tool step read, made or captured, found structurally: the vision
 * marker's refs, the result's screenshot / written-image paths and the paths a
 * `workspace_read` was asked for. Display data only.
 */

import { isWorkspaceVisionImagePath, type ToolVisionRef } from "../../tools/tool-result-vision.js";

/** Pictures listed on one step (a multi-image read, a deck's contact sheets). @provenance cap */
const MAX_STEP_IMAGES = 12;
const PATH_KEYS = ["screenshot_path", "path", "outputPath", "output_path", "file"] as const;
const PATH_LIST_KEYS = ["screenshot_paths", "writtenPaths", "images"] as const;

function imagePaths(value: unknown): string[] {
  const rows = Array.isArray(value) ? value : [value];
  return rows.filter(
    (row): row is string =>
      typeof row === "string" && row.trim().length > 0 && isWorkspaceVisionImagePath(row)
  );
}

function baseName(filePath: string): string {
  return filePath.slice(filePath.lastIndexOf("/") + 1);
}

function sameFile(a: string, b: string): boolean {
  const left = a.replace(/^\.\//, "");
  const right = b.replace(/^\.\//, "");
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
}

/** Absolute marker refs first, then relative result paths and requested paths; one entry per file. */
export function collectStepImages(input: {
  toolName: string;
  args: Record<string, unknown> | undefined;
  record: Record<string, unknown> | null;
  refs: readonly ToolVisionRef[];
}): string[] {
  const candidates = input.refs.map((ref) => ref.path);
  const { record } = input;
  if (record) {
    // A kept copy of a result's picture keeps its file name in another folder: it is the same picture.
    const kept = new Set(candidates.map(baseName));
    const fromResult = [
      ...PATH_LIST_KEYS.flatMap((key) => imagePaths(record[key])),
      ...PATH_KEYS.flatMap((key) => imagePaths(record[key]))
    ];
    candidates.push(...fromResult.filter((path) => !kept.has(baseName(path))));
  }
  if (input.toolName === "workspace_read" && input.args) {
    candidates.push(...imagePaths(input.args.paths), ...imagePaths(input.args.path));
  }
  const images: string[] = [];
  for (const candidate of candidates.map((path) => path.trim())) {
    if (!candidate || images.some((known) => sameFile(known, candidate))) continue;
    images.push(candidate);
    if (images.length >= MAX_STEP_IMAGES) break;
  }
  return images;
}
