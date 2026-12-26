/**
 * Activity labels for the workspace file and code tools, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import { truncate } from "../../../utils/text-utils.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { extractPath, extractQuery, shortPath } from "./tool-label-args.js";

export function workspaceToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "workspace_pwd":
      return phrase("label.finding_current_directory");

    case "workspace_ls": {
      // `pattern` makes the listing a glob (the workspace_glob frontdoor).
      const pattern = typeof parsedArgs?.pattern === "string" ? parsedArgs.pattern.trim() : "";
      if (pattern) return phrase("label.searching_glob", { pattern });
      return phrase("label.listing_path", { path: extractPath(parsedArgs) || "." });
    }

    case "workspace_create": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.creating_path", { path: shortPath(path) })
        : phrase("label.creating_file");
    }
    case "workspace_delete": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.deleting_path", { path: shortPath(path) })
        : phrase("label.deleting_files");
    }
    case "workspace_revert": {
      const paths = Array.isArray(parsedArgs?.paths) ? parsedArgs.paths : [];
      return paths.length > 0
        ? phrase("label.reverting_count", { count: paths.length })
        : phrase("label.reverting_agent_changes");
    }
    case "workspace_move": {
      const to = typeof parsedArgs?.to === "string" ? parsedArgs.to : "";
      return to ? phrase("label.moving_to", { path: shortPath(to) }) : phrase("label.moving_file");
    }
    case "workspace_glob": {
      const pattern = extractPath(parsedArgs);
      return pattern
        ? phrase("label.searching_glob", { pattern })
        : phrase("label.searching_files");
    }
    case "workspace_search": {
      const query = extractQuery(parsedArgs);
      return query ? phrase("label.searching_for", { query }) : phrase("label.searching_workspace");
    }
    default:
      return (
        readLabelPhrase(toolName, parsedArgs) ??
        symbolLabelPhrase(toolName, parsedArgs) ??
        editLabelPhrase(toolName, parsedArgs)
      );
  }
}

/** Reading a file, whole or condensed. */
function readLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "workspace_read": {
      const path = extractPath(parsedArgs);
      const view = typeof parsedArgs?.view === "string" ? parsedArgs.view.toLowerCase() : "full";
      const vision = parsedArgs?.include_vision === true;
      if (path) {
        const display = { path: shortPath(path) };
        if (vision) return phrase("label.reading_path_vision", display);
        if (view === "skeleton") return phrase("label.reading_path_skeleton", display);
        if (view === "excerpt") return phrase("label.reading_path_excerpt", display);
        if (view === "reduce") return phrase("label.reading_path_reduced", display);
        return phrase("label.reading_path", display);
      }
      if (view === "skeleton") return phrase("label.reading_file_skeleton_view");
      if (view === "excerpt") return phrase("label.reading_file_excerpt");
      if (view === "reduce") return phrase("label.reading_file_reduced");
      return phrase(vision ? "label.reading_file_vision" : "label.reading_file");
    }
    case "workspace_reduce": {
      const path = extractPath(parsedArgs);
      return path ? phrase("label.reducing_path", { path }) : phrase("label.reducing_file");
    }
    case "workspace_read_skeleton": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.reading_skeleton_of", { path })
        : phrase("label.reading_file_skeleton");
    }
    case "workspace_read_symbol": {
      const symbol = typeof parsedArgs?.symbol === "string" ? parsedArgs.symbol : "";
      const path = extractPath(parsedArgs);
      if (symbol && path) return phrase("label.reading_symbol_in", { symbol, path });
      if (symbol) return phrase("label.reading_symbol_named", { symbol });
      return phrase("label.reading_symbol");
    }
    default:
      return undefined;
  }
}

/** Symbols, structural search and the code index. */
function symbolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "workspace_find_references": {
      const symbol = typeof parsedArgs?.symbol === "string" ? parsedArgs.symbol : "";
      return symbol
        ? phrase("label.finding_references_to", { symbol })
        : phrase("label.finding_references");
    }
    case "workspace_search_structural": {
      const pattern = typeof parsedArgs?.pattern === "string" ? parsedArgs.pattern : "";
      return pattern
        ? phrase("label.matching_shape", { pattern: truncate(pattern, 60, "") })
        : phrase("label.searching_by_structure");
    }
    case "scip_index_workspace":
      return phrase("label.building_code_index");
    case "workspace_replace_symbol": {
      const symbol = typeof parsedArgs?.symbol === "string" ? parsedArgs.symbol : "";
      return symbol
        ? phrase("label.replacing_symbol_named", { symbol })
        : phrase("label.replacing_symbol");
    }
    case "workspace_rename_symbol": {
      const from = typeof parsedArgs?.from === "string" ? parsedArgs.from : "";
      const to = typeof parsedArgs?.to === "string" ? parsedArgs.to : "";
      return from && to
        ? phrase("label.renaming_from_to", { from, to })
        : phrase("label.renaming_symbol");
    }
    default:
      return undefined;
  }
}

/** Edits of an existing file. */
function editLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "workspace_append": {
      const path = extractPath(parsedArgs);
      return path ? phrase("label.appending_to_path", { path }) : phrase("label.appending_to_file");
    }
    case "workspace_replace": {
      const path = extractPath(parsedArgs);
      return path ? phrase("label.replacing_in_path", { path }) : phrase("label.replacing_in_file");
    }
    case "workspace_edit_anchored": {
      const path = extractPath(parsedArgs);
      return path ? phrase("label.editing_path", { path }) : phrase("label.editing_file");
    }
    case "notebook_edit": {
      const path = extractPath(parsedArgs);
      return path
        ? phrase("label.editing_notebook_path", { path })
        : phrase("label.editing_notebook");
    }
    default:
      return undefined;
  }
}
