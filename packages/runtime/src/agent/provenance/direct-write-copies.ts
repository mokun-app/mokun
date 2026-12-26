/**
 * Writes whose text is another file's: what will land is that file's current
 * text. Without the site, or when it cannot be read, only the source is named.
 */

import { applyPatchHunks } from "../../tools/workspace-write/patch-hunks.js";
import type { PatchHunk } from "../../tools/workspace-write/patch-parse.js";
import { fillSlots } from "../../tools/workspace-write/slot-fill.js";
import type { WriteSite } from "../../tools/workspace-write/write-site.js";
import { readCopySource, type CopiedFile } from "../../tools/workspace-write/write-source.js";
import type { DirectTextWrite } from "./direct-write-readers.js";

const unread: CopiedFile[] = [{ below: "", text: undefined }];

function sourceFiles(from: string, site: WriteSite | undefined): CopiedFile[] {
  const files = site ? readCopySource(from, site) : [];
  return files.length > 0 ? files : unread;
}

const joined = (base: string, below: string): string => (below ? `${base}/${below}` : base);

function copied(from: string, to: string, content: string, below = ""): DirectTextWrite {
  return { path: joined(to, below), content, source: joined(from, below) };
}

/** `workspace_move`: each file arrives with the text it has. */
export function moveWrites(
  args: Record<string, unknown>,
  _sent: () => Record<string, unknown>,
  site?: WriteSite
): DirectTextWrite[] {
  const from = typeof args.from === "string" ? args.from.trim() : "";
  const to = typeof args.to === "string" ? args.to.trim() : "";
  if (!from || !to) return [];
  return sourceFiles(from, site).map((file) => copied(from, to, file.text ?? "", file.below));
}

/** `workspace_append` with `from`: the source's text with its slots filled. */
export function appendCopyWrites(
  args: Record<string, unknown>,
  slots: Readonly<Record<string, string>>,
  site?: WriteSite
): DirectTextWrite[] {
  const from = typeof args.from === "string" ? args.from.trim() : "";
  const path = typeof args.path === "string" ? args.path : "";
  if (!from || !path) return [];
  const [file] = sourceFiles(from, site);
  const text = file?.text ?? "";
  const filled = Object.keys(slots).length > 0 ? fillSlots(text, slots, from) : undefined;
  return [copied(from, path, filled?.ok ? filled.text : text)];
}

/** A patch `Move to`: the source after the hunks, or as it is when they do not apply. */
export function movedPatchWrites(
  from: string,
  to: string,
  hunks: readonly PatchHunk[],
  site?: WriteSite
): DirectTextWrite[] {
  const [file] = sourceFiles(from, site);
  const before = file?.text ?? "";
  const applied = applyPatchHunks(before, hunks);
  return [copied(from, to, applied.ok ? applied.content : before)];
}
