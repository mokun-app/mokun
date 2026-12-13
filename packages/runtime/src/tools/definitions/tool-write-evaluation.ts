/**
 * Post-write evaluation for the executor write plane: compiler-grounded code
 * repair (or diagnostics + quick lint), candidate evaluation, and the UI diff
 * attachment — on the physical subjects the plane captured.
 */

import { lstatSync, readFileSync } from "node:fs";

import type { CodeRepairSession } from "../../diagnostics/code-repair-session.js";
import { runPostEditDiagnostics } from "../../diagnostics/post-edit-diagnostics.js";
import { runQuickLintOnFile } from "../checks/eslint.js";
import { attachUiDiff, buildWriteDiffPreview } from "../workspace-write/diff-preview.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface EvaluatedSubject {
  logical: string;
  physicalRel: string;
  abs: string;
}

type FollowUpDiagnostic = {
  class: "post_write_diagnostics";
  severity: "warning";
  path: string;
  message: string;
  nextAction: "fix_post_write_errors";
};

export interface WriteEvaluation {
  rolledBack: boolean;
  suffixParts: string[];
  followUp: FollowUpDiagnostic[];
}

export function isRegularFile(absPath: string): boolean {
  try {
    return lstatSync(absPath).isFile();
  } catch (error) {
    noteSuppressedError("tool-write-evaluation.isRegularFile", error, "probe");
    return false;
  }
}

/** Diff/repair baselines only — never pull a huge file into memory for them. */
const MAX_TEXT_BASELINE_BYTES = 8 * 1024 * 1024; // @provenance cap

export function readTextOrNull(absPath: string): string | null {
  try {
    const stat = lstatSync(absPath);
    if (!stat.isFile() || stat.size > MAX_TEXT_BASELINE_BYTES) return null;
    return readFileSync(absPath, "utf8");
  } catch (error) {
    noteSuppressedError("tool-write-evaluation.readTextOrNull", error, "probe");
    return null;
  }
}

function followUp(subject: EvaluatedSubject, message: string): FollowUpDiagnostic {
  return {
    class: "post_write_diagnostics",
    severity: "warning",
    path: subject.logical,
    message,
    nextAction: "fix_post_write_errors"
  };
}

export async function evaluateWrittenSubjects(input: {
  workspaceRoot: string;
  codeRepairSession?: CodeRepairSession;
  subjects: readonly EvaluatedSubject[];
  preWriteContents: Map<string, string | null>;
}): Promise<WriteEvaluation> {
  const { workspaceRoot, codeRepairSession } = input;
  const evaluation: WriteEvaluation = { rolledBack: false, suffixParts: [], followUp: [] };
  for (const subject of input.subjects) {
    if (codeRepairSession) {
      const repair = await codeRepairSession.evaluateAfterWrite({
        workspaceRoot,
        relativePath: subject.physicalRel,
        preWriteContent: input.preWriteContents.get(subject.physicalRel) ?? null,
        postWriteContent: readTextOrNull(subject.abs) ?? ""
      });
      if (repair.suffix) evaluation.suffixParts.push(repair.suffix.trim());
      if (repair.rolledBack) evaluation.rolledBack = true;
      continue;
    }
    const diagnostics = await runPostEditDiagnostics(workspaceRoot, subject.physicalRel);
    const lintReport = await runQuickLintOnFile(workspaceRoot, subject.physicalRel);
    if (diagnostics) {
      evaluation.followUp.push(
        followUp(
          subject,
          `${subject.logical} has errors after this edit: ${diagnostics.replace(/\s+/g, " ").trim()}`
        )
      );
    }
    if (lintReport) {
      evaluation.followUp.push(
        followUp(
          subject,
          `${subject.logical} failed eslint: ${lintReport.replace(/\s+/g, " ").trim()}`
        )
      );
    }
  }
  return evaluation;
}

function mergeFollowUpDiagnosticsIntoResult(
  result: string,
  diagnostics: FollowUpDiagnostic[]
): string {
  try {
    const parsed = JSON.parse(result) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || parsed.success === false) return result;
    return JSON.stringify({ ...parsed, follow_up_diagnostics: diagnostics });
  } catch {
    return result;
  }
}

/** Result + repair suffix / follow-up diagnostics + UI-only diffs (stripped before history). */
export function composeWriteResult(
  result: string,
  evaluation: WriteEvaluation,
  subjects: readonly EvaluatedSubject[],
  preWriteContents: Map<string, string | null>
): string {
  const diffParts: string[] = [];
  for (const subject of subjects) {
    const after = readTextOrNull(subject.abs);
    if (after === null) continue;
    const preview = buildWriteDiffPreview(
      preWriteContents.get(subject.physicalRel) ?? null,
      after,
      subject.logical
    );
    if (preview.diff.trim()) diffParts.push(preview.diff);
  }
  const withSuffix =
    evaluation.suffixParts.length > 0
      ? `${result}\n\n${evaluation.suffixParts.join("\n\n")}`
      : evaluation.followUp.length > 0
        ? mergeFollowUpDiagnosticsIntoResult(result, evaluation.followUp)
        : result;
  return diffParts.length > 0 ? attachUiDiff(withSuffix, diffParts.join("\n\n")) : withSuffix;
}
