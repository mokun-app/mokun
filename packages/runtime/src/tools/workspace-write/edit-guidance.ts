/**
 * Edit-strategy plane: how this model should edit files end-to-end.
 *
 * Industry practice (Aider / Claude Code / Cline): search/replace + symbol/AST
 * for capable models; whole-file for fragile locals. Hash-anchored edits stay
 * as recovery only — custom schemas tax local models hard.
 */

import type { ModelRuntimeProfile } from "../../models/model-runtime-profile.js";

export type PreferredEditFormat = ModelRuntimeProfile["preferredEditFormat"];

/** Tools that perform targeted file edits (counted by the edit-efficiency metrics). */
export const PRECISION_EDIT_TOOL_NAMES = new Set([
  "workspace_replace",
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_rename_symbol"
]);

export const EDIT_TELEMETRY_TOOL_NAMES = new Set([
  ...PRECISION_EDIT_TOOL_NAMES,
  "workspace_create",
  "workspace_append"
]);

export function isEditTelemetryToolName(name: string): boolean {
  return EDIT_TELEMETRY_TOOL_NAMES.has(name);
}

/**
 * Markup / data files have no symbol index. Recovery must not send the model
 * to `workspace_replace_symbol` on them — one predicate, every builder
 * and the diagnostic envelope read this.
 */
const NON_SYMBOL_EDIT_EXTENSIONS = new Set([
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".json",
  ".jsonc",
  ".md",
  ".markdown",
  ".txt",
  ".svg",
  ".xml",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".csv"
]);

export function pathKindHasSymbols(filePath: string | undefined): boolean {
  if (!filePath) return true;
  const normalized = filePath.replace(/\\/g, "/");
  const dot = normalized.lastIndexOf(".");
  const slash = normalized.lastIndexOf("/");
  if (dot < 0 || dot < slash) return true;
  return !NON_SYMBOL_EDIT_EXTENSIONS.has(normalized.slice(dot).toLowerCase());
}

/** Suggested precision / rewrite tools for this path and edit format. */
export function editToolsForPath(
  filePath: string | undefined,
  format: PreferredEditFormat
): { allowSymbolEdit: boolean; suggestedTools: string[] } {
  const allowSymbolEdit = pathKindHasSymbols(filePath);
  if (format === "whole") {
    return {
      allowSymbolEdit,
      suggestedTools: ["workspace_create", "workspace_append", "workspace_read"]
    };
  }
  if (!allowSymbolEdit) {
    return {
      allowSymbolEdit,
      suggestedTools: ["workspace_replace", "workspace_read"]
    };
  }
  return {
    allowSymbolEdit,
    suggestedTools: ["workspace_replace_symbol", "workspace_edit_anchored", "workspace_read"]
  };
}

/**
 * Whether workspace_read should inject hash anchors when include_anchors is omitted.
 * Hashline profiles default anchors on — the replace cascade strips anchors before match.
 */
export function shouldDefaultIncludeAnchors(format?: PreferredEditFormat): boolean {
  return format === "hashline";
}

/**
 * Explicit `include_anchors` wins (true or false). Omitted follows the
 * hashline default. `"False"` is coerced by `coerceOptionalBoolean` first.
 */
export function resolveIncludeAnchors(
  explicit: boolean | undefined,
  format?: PreferredEditFormat
): boolean {
  if (explicit === true) return true;
  if (explicit === false) return false;
  return shouldDefaultIncludeAnchors(format);
}

/**
 * How an EXISTING file gets rewritten — the one answer every write voice gives
 * (prompt, recovery modes, the empty-create block, diagnostics). A single call is
 * atomic; a chunk sequence (create + append) over an existing file is not — an
 * interrupted one truncates the file — so only the whole-file profile, which has no
 * precision edits, keeps it. The ~150-line figure is advice on generation cost, not a
 * limit: a create overwrites a file of any size.
 */
export function existingFileRewriteLane(format: PreferredEditFormat): string {
  if (format === "whole") {
    return "rewrite it with one `workspace_create` holding the complete file when it fits; otherwise `workspace_create` the first chunk, then `workspace_append` the rest";
  }
  return (
    "edit it in place with `workspace_replace` hunks copied from a fresh read; a small file (~150 lines) " +
    "may instead be rewritten by ONE `workspace_create` with the complete content. Never `workspace_create` " +
    "a partial file and continue with `workspace_append` on an existing path"
  );
}

export function buildFileEditingPromptSection(format: PreferredEditFormat): string {
  if (format === "whole") {
    return `FILE EDITING (whole-file strategy — your model profile)
Exact search/replace is unreliable for your model profile, so write files in whole sections instead of using \`workspace_replace\` or \`workspace_edit_anchored\`.

**New or large files**
1. \`workspace_create\` — the complete file in one call.
2. \`workspace_append\` only to finish a cut-off write, one section per call.
3. \`workspace_read\` — verify after each major section.

**Existing small files (under ~150 lines)**
- \`workspace_create\` intentional full rewrite is OK when the whole file fits in one call.

**Exploration (cheap)**
- \`workspace_read\` with \`view: "skeleton"\` — signatures only, before full reads.
- \`workspace_ls\` with \`pattern\` / \`workspace_search\` — find files first.

**Repairs after append corruption**
- Stop appending. Use \`workspace_create\` for a clean full-file rewrite in chunks.`;
  }

  if (format === "hashline") {
    return `FILE EDITING (hash-anchored strategy — your model profile)
Exact string matches are error-prone for your model profile. Reads prefix each line with its own tag word and §, e.g. \`Kernel§<!DOCTYPE html>\` (\`Word\` here is a placeholder, never a literal tag). Paste such lines directly into \`old_string\`; the harness strips anchors before matching.

**Targeted edits (default ladder)**
1. \`workspace_read\` — anchors are ON by default (\`Word§\` prefixes, not on disk). Pass \`include_anchors: false\` for a plain numbered read (minified files, or when reconstructing a whole file).
2. \`workspace_replace\` — copy anchored lines into \`old_string\`. Batch same-file edits via \`edits\`; multi-file refactors via \`edits[]\` with per-edit \`path\`.
3. \`workspace_replace_symbol\` — whole function/class when you know the symbol name.
4. \`workspace_rename_symbol\` — renames across paths.

**New files**
- \`workspace_create\` the whole file; \`workspace_append\` only to finish a cut-off write.

**Recovery**
- After two match_miss failures on one path — or at once when the block you replace is large: \`workspace_edit_anchored\` with \`anchor\` + \`end_anchor\` (range) or \`replace_block\` / \`delete_block\`. An anchor is the read's tag + § + the source line (\`Kernel§<main>\`) or the unique source line alone. Do not retype a large block.
- Rewriting an existing file: ${existingFileRewriteLane(format)}.

**Rules**
- Never guess needles — re-read with anchors first.
- Prefer symbol tools for structural edits; hash-anchored replace for line/region patches.`;
  }

  return `FILE EDITING (search/replace strategy)
Edit by replacing a unique \`old_string\` with \`new_string\`. The harness tolerates EOL and indent drift when the core is unique — it does NOT do semantic fuzzy match. Do NOT default to Word§ anchors.

**Targeted edits on existing files (default ladder)**
1. \`workspace_read\` (plain line numbers; use \`view: "skeleton"\` for signatures; no \`include_anchors\` unless recovery) or \`workspace_search\`.
2. \`workspace_replace\` — unique contiguous block (PREFERRED for line/region patches). Copy text from the fresh read; never retry an identical failing needle. Several changes to the SAME file go in one call via \`edits\`; several FILES in one call via \`edits[]\` with per-edit \`path\`. Hash anchors (\`Word§line\` from \`include_anchors\`) paste cleanly into \`old_string\`.
3. \`workspace_replace_symbol\` — whole function/class/method body when you know the symbol name (PREFERRED for structural edits).
4. \`workspace_rename_symbol\` — renames across paths (PREFERRED over search/replace for renames).

**New files**
- \`workspace_create\` the whole file; \`workspace_append\` only to finish a cut-off write.

**Recovery only (after replace/symbol failed twice)**
- \`workspace_read\` with \`include_anchors: true\`, then \`workspace_edit_anchored\` (Word§ lines).
- For a whole construct there, use the block ops (\`replace_block\` / \`delete_block\` / \`insert_after_block\`): anchor ONLY the opening line and the closing line is resolved from the syntax tree. Never count to a block's end yourself — an end anchor that is off by one line leaves a dangling brace or eats the next declaration.
- Rewriting an existing file: ${existingFileRewriteLane(format)}.

**Rules**
- Never guess \`old_string\` from memory — re-read first.
- Prefer one unique block; if ambiguous, enlarge context, set \`replace_all\`, or use \`workspace_replace_symbol\`.
- Batch related reads via \`paths\`, several same-file edits via \`workspace_replace\` \`edits\`, and multi-file refactors via \`edits[]\` with per-edit \`path\`.`;
}

export function targetedRepairHint(format: PreferredEditFormat): string {
  if (format === "whole") {
    return "use workspace_create for a clean full-file repair in chunks, or workspace_append for missing sections";
  }
  if (format === "hashline") {
    return "Word§ markers are display chrome (stripped from edit/search arguments) and do not make duplicate lines unique — use a unique span, replace_all, or workspace_replace_symbol for a whole-function fix";
  }
  return "use workspace_replace with a unique old_string from a fresh workspace_read, or workspace_replace_symbol for a whole-function fix; only if those fail twice, use include_anchors=true + workspace_edit_anchored";
}

export function replaceLoopRecoveryHint(format: PreferredEditFormat): string {
  if (format === "whole") {
    return "IMPORTANT: Exact search/replace keeps failing for this model. Use workspace_create/workspace_append instead of retrying it.";
  }
  if (format === "hashline") {
    return "IMPORTANT: Word§ markers are stripped from all edit/search arguments and do not make duplicate lines unique. Use a unique span, replace_all, or workspace_replace_symbol. Do NOT retry an identical bare string needle.";
  }
  return "IMPORTANT: If workspace_replace failed, first use any suggested_old_string / preview bytes you already have, or try a larger unique old_string (do NOT resubmit the identical needle). Use one targeted plain workspace_read only when you still need exact bytes not already shown. Prefer workspace_replace_symbol for a whole-function fix. Only then use include_anchors=true + workspace_edit_anchored.";
}

export function isPrecisionEditFailure(stuckOn: string): boolean {
  return /workspace_replace|workspace_edit|workspace_edit_anchored|workspace_replace_symbol|workspace_rename_symbol/.test(
    stuckOn
  );
}
