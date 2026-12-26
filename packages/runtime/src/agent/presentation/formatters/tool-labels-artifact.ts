/**
 * Activity labels for artifacts and the Office document tools, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import { resolveEffectiveArtifactToolName } from "../../../tools/artifact/artifact-actions.js";
import { truncate } from "../../../utils/text-utils.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { displayArtifactPath, extractPath } from "./tool-label-args.js";

export function artifactToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  const effective = resolveEffectiveArtifactToolName(toolName, parsedArgs);
  switch (effective) {
    case "list_artifacts": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.listing_path", { path: displayArtifactPath(path) })
        : phrase("label.listing_artifacts");
    }
    case "read_artifact": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.reading_path", { path: displayArtifactPath(path) })
        : phrase("label.reading_artifact");
    }
    case "get_artifact_craft": {
      const named = parsedArgs?.medium ?? parsedArgs?.family ?? parsedArgs?.id;
      const family = typeof named === "string" ? named.trim() : "";
      return family && family !== "list"
        ? phrase("label.loading_craft", { family })
        : phrase("label.loading_artifact_craft");
    }
    case "create_inline_widget":
      return phrase("label.creating_inline_widget");
    case "create_artifact":
    case "create_whiteboard_artifact": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.creating_path", { path: displayArtifactPath(path) })
        : phrase("label.creating_artifact");
    }
    case "update_artifact": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.updating_path", { path: displayArtifactPath(path) })
        : phrase("label.updating_artifact");
    }
    case "patch_artifact": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.patching_path", { path: displayArtifactPath(path) })
        : phrase("label.patching_artifact");
    }
    case "validate_artifact": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.checking_path", { path: displayArtifactPath(path) })
        : phrase("label.checking_artifact");
    }
    default:
      return officeDocumentLabelPhrase(effective, parsedArgs);
  }
}

/** Presentations, Word documents and spreadsheets. */
function officeDocumentLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "create_presentation": {
      const title =
        typeof parsedArgs.title === "string" ? truncate(parsedArgs.title.trim(), 50, "") : "";
      const slides = Array.isArray(parsedArgs.slides) ? parsedArgs.slides.length : 0;
      if (title) {
        return slides
          ? phrase("label.creating_presentation_slides", { title, slides })
          : phrase("label.creating_presentation_titled", { title });
      }
      return phrase("label.creating_presentation");
    }
    case "create_document": {
      const title =
        typeof parsedArgs.title === "string" ? truncate(parsedArgs.title.trim(), 50, "") : "";
      return title
        ? phrase("label.creating_word_document_titled", { title })
        : phrase("label.creating_word_document");
    }
    case "edit_document": {
      const file =
        typeof parsedArgs.path === "string"
          ? truncate(parsedArgs.path.split(/[\\/]/).pop() ?? "", 50, "")
          : "";
      const ops = Array.isArray(parsedArgs.ops) ? parsedArgs.ops.length : 0;
      if (file) {
        return ops
          ? phrase("label.editing_file_changes", { file, ops })
          : phrase("label.editing_file_quoted", { file });
      }
      return phrase("label.editing_document");
    }
    case "create_spreadsheet": {
      const title =
        typeof parsedArgs.title === "string" ? truncate(parsedArgs.title.trim(), 50, "") : "";
      return title
        ? phrase("label.creating_excel_titled", { title })
        : phrase("label.creating_excel_workbook");
    }
    default:
      return undefined;
  }
}
