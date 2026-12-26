import { parseDocumentRef } from "../../utils/document-ref.js";

/**
 * Spellings a handler accepts for a path-bearing argument, per tool and
 * canonical key. `canonicalizePathBearingArgs` collapses them before the
 * permission facts and the path boundary judge the call, so the key the judge
 * reads is the key the handler reads. A canonical value that is present wins;
 * the alias is then dropped, never left behind for a handler to prefer.
 * `tool-effects-read-only.test.ts` fails a handler that reads a path-like key
 * neither canonical nor declared here.
 */
export const PATH_ARG_ALIASES: Readonly<
  Record<string, Readonly<Record<string, readonly string[]>>>
> = {
  workspace_read: { path: ["file", "filename"] },
  // `upload` reads local files through these keys; a `file:` URL in `url` is a
  // local read too, and `resolvePaneTarget` refuses credential files there.
  browser: { files: ["paths", "file", "path"] },
  download_file: { path: ["file", "dest", "destination", "output"] },
  run_analysis: {
    file: ["filename", "source"],
    files: ["file_paths", "attachments"],
    inputs: ["refs"],
    output_file: ["output", "output_path", "dest", "destination"]
  },
  create_spreadsheet: { path: ["file"] },
  edit_document: { path: ["file"] },
  create_presentation: { path: ["outputPath"] },
  workspace_search_structural: { path: ["dir", "file"] },
  workspace_find_references: { path: ["file"] },
  workspace_navigate: { path: ["dir", "file"] }
};

function hasValue(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== undefined && value !== null;
}

export function collapsePathAliases(toolName: string, out: Record<string, unknown>): void {
  for (const [canonical, aliases] of Object.entries(PATH_ARG_ALIASES[toolName] ?? {})) {
    for (const alias of aliases) {
      if (!(alias in out)) continue;
      if (!hasValue(out[canonical]) && hasValue(out[alias])) out[canonical] = out[alias];
      delete out[alias];
    }
  }
  if (toolName !== "workspace_read") return;
  // `file#anchor` in `ref` or `path`: the file part is the judged path.
  const ref = typeof out.ref === "string" ? out.ref.trim() : "";
  const path = typeof out.path === "string" ? out.path.trim() : "";
  if (ref) {
    const parsed = parseDocumentRef(ref);
    if (parsed.anchor && parsed.file) out.path = parsed.file;
    else if (!parsed.anchor && !path) out.path = ref;
  } else if (path.includes("#")) {
    const parsed = parseDocumentRef(path);
    if (parsed.anchor && parsed.file) {
      out.ref = path;
      out.path = parsed.file;
    }
  }
}
