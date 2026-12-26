import { findBalanceErrors } from "./structure-delimiters.js";
import { JSON_RE, TS_JS_RE, OFFICE_CONTAINER_RE } from "./structure-file-kinds.js";
import { findAppendStructureErrors, findPlacementErrors } from "./structure-prologue.js";
import { syntaxDiagnostics } from "./structure-syntax.js";
import { assessToWarning, type WriteStructureAssessment } from "./write-structure.js";
import { isOffered, type OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import { classifyJson } from "../../agent/dialect/json-document.js";

type WriteTransitionOperation = "write" | "create" | "replace";

interface StructuralDiagnostics {
  placementErrors: string[];
  balanceErrors: string[];
}

export type { WriteStructureAssessment };

/**
 * Hard refuse only: text writes that cannot produce a valid structured document.
 * JSON append into a non-empty file always corrupts it. Office binaries
 * (.docx/.xlsx/.pptx) are the same class: a text write destroys the container.
 * Structure/placement/syntax are soft — see `assessWriteStructure`.
 */
export function assertJsonAppendAllowed(
  relativePath: string,
  existing: string,
  offered?: OfferedTools
): void {
  if (OFFICE_CONTAINER_RE.test(relativePath)) {
    throw new Error(
      `Safety Guard: Refusing text write on Office file "${relativePath}". ` +
        `It is a binary OOXML container; a text write would corrupt it.${officeNextStep(offered)}`
    );
  }
  if (JSON_RE.test(relativePath) && existing.trim().length > 0) {
    throw new Error(
      `Safety Guard: Refusing workspace_append on JSON file "${relativePath}". ` +
        `JSON is a single structured document; ${jsonNextStep(offered)}`
    );
  }
}

const OFFICE_CREATE_TOOLS: Record<string, string> = {
  docx: "create_document",
  xlsx: "create_spreadsheet",
  pptx: "create_presentation"
};

/** The offered tool that changes an Office file, so the refusal is never a dead end. */
function officeNextStep(offered: OfferedTools): string {
  const edit = isOffered(offered, "edit_document");
  const create = Object.values(OFFICE_CREATE_TOOLS).filter((tool) => isOffered(offered, tool));
  const parts = [
    ...(edit ? ["`edit_document` to change an existing file"] : []),
    ...(create.length > 0 ? [`${create.map((t) => `\`${t}\``).join(" / ")} to make a new one`] : [])
  ];
  return parts.length > 0 ? ` Use ${parts.join(", ")}.` : "";
}

function jsonNextStep(offered: OfferedTools): string {
  const create = isOffered(offered, "workspace_create");
  const replace = isOffered(offered, "workspace_replace");
  if (create && replace) {
    return "use workspace_create for a complete rewrite or workspace_replace for a targeted edit.";
  }
  if (create) return "use workspace_create for a complete rewrite.";
  if (replace) return "use workspace_replace for a targeted edit.";
  return "rewrite it as one complete document or make a targeted edit.";
}

/**
 * Post-write structural assessment. Never blocks the write — issues become a
 * warning on the tool result so the model can fix in place instead of regenerating.
 */
export async function assessWriteStructure(
  relativePath: string,
  oldContent: string | undefined,
  newContent: string,
  operation: WriteTransitionOperation | "append",
  options?: { rawAppend?: string }
): Promise<WriteStructureAssessment> {
  const issues: string[] = [];

  if (operation === "append" && oldContent && oldContent.trim().length > 0 && options?.rawAppend) {
    for (const err of findAppendStructureErrors(relativePath, options.rawAppend)) {
      issues.push(err);
    }
  }

  const newStructural = structuralDiagnostics(relativePath, newContent);
  issues.push(...newStructural.placementErrors);

  const oldStructural = oldContent ? structuralDiagnostics(relativePath, oldContent) : undefined;
  const oldWasStructurallyValid =
    oldContent !== undefined &&
    (oldStructural?.placementErrors.length ?? 0) === 0 &&
    (oldStructural?.balanceErrors.length ?? 0) === 0;
  // Incomplete first chunks (create of a new unbalanced file) stay silent —
  // intentional large-file chunking. Warn once the file was previously valid
  // or the op is a full write/replace.
  const operationMustBeComplete = operation === "write" || oldWasStructurallyValid;
  if (newStructural.balanceErrors.length > 0 && operationMustBeComplete) {
    issues.push(...newStructural.balanceErrors.slice(0, 3));
  }

  if (JSON_RE.test(relativePath)) {
    const after = classifyJson(newContent);
    if (after.kind === "neither") {
      issues.push(`invalid JSON: ${after.error}`);
    } else if (
      after.kind === "jsonc" &&
      (oldContent === undefined || classifyJson(oldContent).kind !== "jsonc")
    ) {
      issues.push(
        `JSON file has a ${after.found}; strict JSON parsers (npm, JSON.parse) reject it. Remove it unless this file is JSONC (tsconfig, .vscode/*).`
      );
    }
    return assessToWarning(relativePath, uniqueIssues(issues));
  }

  if (TS_JS_RE.test(relativePath)) {
    const newDiagnostics = await syntaxDiagnostics(relativePath, newContent);
    if (newDiagnostics.length > 0) {
      const oldDiagnostics = oldContent ? await syntaxDiagnostics(relativePath, oldContent) : [];
      const oldWasValid = oldContent !== undefined && oldDiagnostics.length === 0;
      const syntaxMustBeComplete = operation === "write" || oldWasValid;
      if (syntaxMustBeComplete) {
        issues.push(...newDiagnostics.slice(0, 3));
      }
    }
  }

  return assessToWarning(relativePath, uniqueIssues(issues));
}

function uniqueIssues(issues: string[]): string[] {
  return [...new Set(issues)];
}

function structuralDiagnostics(relativePath: string, content: string): StructuralDiagnostics {
  return {
    placementErrors: findPlacementErrors(relativePath, content),
    balanceErrors: findBalanceErrors(relativePath, content)
  };
}
