/**
 * Structural-search craft — reject non-AST patterns before ast-grep.
 *
 * Class: hollow "0 matches" for malformed input (a path/route/URL or bare
 * English phrase offered as an AST shape). Same fidelity idea as airlock —
 * do not let a bad ask look like an empty codebase.
 */

import { navigationToolMention } from "./tool-selectors.js";

/** ast-grep metavariables: `$NAME` one node, `$$$ARGS` node list. */
const META_VAR_RE = /\$\$\$|\$[A-Za-z_][A-Za-z0-9_]*/;

/** Absolute/URL-shaped path or route string — not a parseable code node. */
const PATH_OR_ROUTE_RE =
  /^(?:\/[\w.-]+(?:\/[\w.[\]-]+)*\/?|[A-Za-z]:\\[\w.\\-]+|(?:https?:\/\/|file:).+)$/i;

const FILENAME_RE = /^[A-Za-z0-9_.-]+\.(?:[cm]?[jt]sx?|vue|svelte|py|go|rs|java|kt|swift)$/;

const CODEISH_RE =
  /[{}();=<>]|=>|\b(?:function|class|const|let|var|import|export|return|if|for|while|try|catch|await|async|type|interface|enum|def|fn|pub|struct)\b/;

export type StructuralPatternKind = "ok" | "path_or_route" | "bare_literal" | "empty";

export function classifyStructuralPattern(pattern: string): StructuralPatternKind {
  const trimmed = pattern.trim();
  if (!trimmed) return "empty";
  if (PATH_OR_ROUTE_RE.test(trimmed) || FILENAME_RE.test(trimmed)) return "path_or_route";
  if (META_VAR_RE.test(trimmed) || CODEISH_RE.test(trimmed)) return "ok";
  return "bare_literal";
}

/** Outcome code of a rejected pattern; the call's JSON carries it as `error_code`. */
export const PATTERN_SHAPE_CODE = "pattern_shape";

export function formatStructuralPatternRejection(
  pattern: string,
  kind: Exclude<StructuralPatternKind, "ok">,
  toolLabel: string = navigationToolMention("structural")
): string {
  const examples = [
    "export function $NAME($$$ARGS) { $$$BODY }",
    "useEffect($FN, [])",
    "try { $$$BODY } catch ($E) { $$$HANDLER }",
    "await $OBJ.$METHOD($$$ARGS)"
  ];
  const reason =
    kind === "empty"
      ? "pattern is empty"
      : kind === "path_or_route"
        ? "pattern looks like a path/route/URL, not an AST shape"
        : "pattern is a bare literal/phrase without code syntax or $ metavariables";
  return [
    `${toolLabel} rejected: ${reason}.`,
    `Got: ${JSON.stringify(pattern.slice(0, 120))}`,
    "This tool matches CODE SHAPE (ast-grep), not filesystem paths, URL routes, or natural-language phrases.",
    "Examples:",
    ...examples.map((ex) => `  - ${ex}`),
    "For a path or literal string use `workspace_search` (or `workspace_ls` with `pattern` for filenames).",
    "For a concept/behavior (what, not where) use the semantic knowledge search first."
  ].join("\n");
}
