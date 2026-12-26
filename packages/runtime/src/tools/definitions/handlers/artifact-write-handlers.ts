import type { SandboxRootSource } from "../../sandbox-roots.js";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { planReplaceBatch, type ReplaceBatchEdit } from "../../workspace-write/batch.js";
import { buildReplaceDiagnosticError } from "../../workspace-write/replace-diagnostic-error.js";
import type { ToolDiagnosticNextAction } from "../../tool-result/tool-diagnostic-envelope.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  deriveArtifactPathFromContent,
  normalizeArtifactRequestedPath
} from "../../artifact/artifact-path-utils.js";
import { saveArtifactContent } from "../../artifact/artifact-save.js";
import { exportArtifactPdf, wantsArtifactPdf, withPdfExport } from "./artifact-pdf-export.js";
import {
  artifactNamingOnDisk,
  resolveArtifactPath,
  resolveArtifactPathForRead
} from "../../artifact/artifact-resolve.js";

export async function handleCreateOrUpdateArtifact(
  name: "create_artifact" | "update_artifact",
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  checkpointManager?: { recordBeforeWrite(filePath: string): void }
): Promise<string> {
  const content = typeof args.content === "string" ? args.content : "";
  if (!content) throw new Error(`${name} requires content`);
  const requestedPath = typeof args.path === "string" ? args.path : "";
  // update_artifact targets an existing file, so a missing path is a genuine
  // error. For create_artifact we derive a durable path from the title/content
  // instead of hard-failing — local models frequently omit `path` and the
  // failure just makes them re-plan and loop.
  const naming = artifactNamingOnDisk(workspaceRoot, roots);
  const normalizedPath =
    !requestedPath.trim() && name === "create_artifact"
      ? deriveArtifactPathFromContent(content, args.title, naming)
      : normalizeArtifactRequestedPath(requestedPath, content, naming);
  const { abs, rel } = resolveArtifactPath(workspaceRoot, normalizedPath, roots);
  const saved = await saveArtifactContent(workspaceRoot, abs, rel, content, {
    mode: name === "create_artifact" ? "created" : "updated",
    title: args.title,
    template: args.template,
    sourcePrompt: args.source_prompt,
    changeSummary: args.change_summary,
    checkpointManager
  });
  if (!wantsArtifactPdf(args) || saved.success !== true || !/\.html?$/i.test(rel))
    return JSON.stringify(saved);
  // Print the page as saved (the save plane may have applied fix-ups).
  const exported = await exportArtifactPdf(workspaceRoot, abs, rel, await readFile(abs, "utf8"), {
    checkpointManager,
    landscape: false
  });
  return JSON.stringify(withPdfExport(saved, exported));
}

/**
 * Pages a missing patch target's folder holds, named in the refusal so the
 * model retries with the real path; the harness never guesses which was meant.
 * @provenance cap
 */
const PAGES_LISTED = 8;

type PatchEdit = ReplaceBatchEdit & { number: number };

/** The model's replacements as batch edits; an entry with neither old nor new text carries nothing. */
function patchEdits(replacements: readonly unknown[]): PatchEdit[] {
  const edits: PatchEdit[] = [];
  for (const [index, raw] of replacements.entries()) {
    if (!raw || typeof raw !== "object") {
      throw new Error(`replacement ${index + 1} must be an object`);
    }
    const replacement = raw as Record<string, unknown>;
    const oldText = typeof replacement.old_string === "string" ? replacement.old_string : "";
    const newText = typeof replacement.new_string === "string" ? replacement.new_string : "";
    if (!oldText && !newText) continue;
    if (!oldText) throw new Error(`replacement ${index + 1} requires old_string`);
    edits.push({
      oldText,
      newText,
      replaceAll: replacement.replace_all === true,
      number: index + 1
    });
  }
  if (edits.length === 0) throw new Error("patch_artifact requires at least one replacement");
  return edits;
}

async function readPatchTarget(abs: string, rel: string): Promise<string> {
  try {
    return await readFile(abs, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const pages = await readdir(path.dirname(abs)).catch((listError: unknown) => {
      noteSuppressedError("artifact-write-handlers.readPatchTarget", listError, "probe");
      return [] as string[];
    });
    const listed = pages.filter((name) => /\.(html?|md|svg)$/i.test(name)).slice(0, PAGES_LISTED);
    const hint = listed.length > 0 ? ` Its folder holds: ${listed.join(", ")}.` : "";
    throw new Error(`patch_artifact: no artifact at ${rel}.${hint}`);
  }
}

/** What a failed patch should do next, naming only the artifact tools. */
function artifactPatchRemedies(
  kind: "not_found" | "ambiguous",
  suggestedOldString: string | undefined
): { nextAction: ToolDiagnosticNextAction; alternateActions: string[] } {
  if (kind === "ambiguous") {
    return {
      nextAction: "set_replace_all",
      alternateActions: ["set replace_all: true", "enlarge old_string until unique"]
    };
  }
  return {
    nextAction:
      suggestedOldString !== undefined ? "paste_suggested_old_string" : "targeted_workspace_read",
    alternateActions: [
      "artifact action=read for the exact current text, then patch only the small changed span",
      "artifact action=update only for an intentional full rewrite"
    ]
  };
}

export async function handlePatchArtifact(
  workspaceRoot: string,
  args: Record<string, unknown>,
  roots: SandboxRootSource,
  checkpointManager?: { recordBeforeWrite(filePath: string): void }
): Promise<string> {
  const { abs, rel } = await resolveArtifactPathForRead(workspaceRoot, args.path, roots);
  const edits = patchEdits(Array.isArray(args.replacements) ? args.replacements : []);
  const original = await readPatchTarget(abs, rel);
  // The workspace edit tools' cascade: exact, then whitespace / punctuation tolerant.
  const plan = planReplaceBatch(original, edits);
  if (!plan.ok) {
    const failed = edits[plan.failedIndex]!;
    const what = plan.failure.kind === "ambiguous" ? "matched more than once" : "did not match";
    throw buildReplaceDiagnosticError({
      relativePath: rel,
      label: `patch_artifact failed: replacement ${failed.number} ${what} in ${rel}; nothing was changed`,
      kind: plan.failure.kind === "ambiguous" ? "ambiguous_match" : "match_miss",
      oldString: failed.oldText,
      diagnosis: plan.failure.diagnosis,
      preview: plan.failure.preview,
      ...(plan.failure.suggestedOldString !== undefined
        ? { suggestedOldString: plan.failure.suggestedOldString }
        : {}),
      remedies: artifactPatchRemedies(plan.failure.kind, plan.failure.suggestedOldString)
    });
  }

  const saved = await saveArtifactContent(workspaceRoot, abs, rel, plan.content, {
    mode: "patched",
    changeSummary: args.change_summary,
    checkpointManager
  });
  return JSON.stringify({
    ...saved,
    applied: edits.map((edit, index) => ({
      index: edit.number,
      count: plan.occurrences[index] ?? 1,
      ...(plan.strategies[index] !== "simple" ? { matched: plan.strategies[index] } : {})
    })),
    message: saved.quality
      ? "Patch applied. Review the returned quality report for static QA; avoid a full artifact action=update for additional small fixes."
      : "Patch applied."
  });
}
