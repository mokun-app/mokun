/**
 * Structural act class for the submit snapshot — no natural-language word
 * tables.
 *
 * What this module reads is the same in every language: pasted failure
 * output (stack frames, `XxxError:` lines, errno codes, tracebacks, compiler
 * diagnostics) and the workspace occupancy. Everything that needs the
 * *meaning* of the request — a defect report written in prose, a question,
 * "keep going until done" — is the contrastive overlay's job
 * (`task-harness-semantic.ts`), which runs for every language with the same
 * prototypes and thresholds.
 *
 * Empty occupancy *is* greenfield — the tree, not the phrasing. An existing
 * or sparse tree is `bounded_act` unless the overlay or a structural signal
 * says otherwise.
 */

import type { UserActClass, WorkspaceOccupancy } from "./task-harness-types.js";

const UNICODE_WORD_BOUNDARY =
  "(?:(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_])|(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_]))";

/** Rewrite ASCII `\b` to a Unicode letter boundary and add the `u` flag. */
export function unicodeWordRegExp(re: RegExp, extraFlags = ""): RegExp {
  const flags = new Set([...re.flags, ..."u", ...extraFlags]);
  return new RegExp(re.source.replace(/(?<!\\)\\b/g, UNICODE_WORD_BOUNDARY), [...flags].join(""));
}

/** Implementation submits — latest user intent should suppress research/finish chrome. */
export function isImplementationActClass(actClass: UserActClass | undefined): boolean {
  return actClass === "until_done" || actClass === "bounded_act" || actClass === "greenfield_build";
}

/**
 * Failure output a user pasted: what a runtime, compiler or shell printed,
 * not words the user chose — identical whatever language surrounds it.
 */
const ERRNO_CODE = "(?:ENOENT|EACCES|EADDRINUSE|ECONNREFUSED|ETIMEDOUT|EPERM|ERR_[A-Z_]{3,})";

const PASTED_FAILURE_OUTPUT: readonly RegExp[] = [
  // `TypeError: …`, `Uncaught Error: …`, `panic: …`, `fatal: …` at a line start.
  /(?:^|\n)\s*(?:Uncaught\s+(?:\(in promise\)\s+)?)?(?:\w*(?:Error|Exception)|panic|fatal)\s*:\s*\S/,
  // JS / JVM / .NET stack frames: `    at fn (src/app.ts:12:5)`.
  /(?:^|\n)\s+at\s+(?:[\w$.<>[\] ]+\s+)?\(?(?:file:\/\/)?[\w./\\@~-]+:\d+(?::\d+)?\)?/,
  // Python traceback header and frames.
  /Traceback \(most recent call last\)|(?:^|\n)\s*File "[^"]+", line \d+/,
  // errno / Node error codes.
  // A code is output only where it is printed: opening a line, after an
  // `XxxError:` label, or as `code: 'EX'` — "handle EACCES in the cache dir" is prose.
  new RegExp(`(?:^|\\n)[ \\t]*(?:[-*>$#]\\s*)?${ERRNO_CODE}\\b`),
  new RegExp(`\\b\\w*Error\\s*(?:\\[${ERRNO_CODE}\\]|:[^\\n]{0,60}?\\b${ERRNO_CODE}\\b)`),
  new RegExp(`\\bcode['"]?\\s*[:=]\\s*['"]${ERRNO_CODE}['"]`),
  // Compiler diagnostics: `src/a.ts(3,7): error TS2304`, `main.rs:4:5: error[E0308]`.
  /[\w./\\-]+\.\w+[(:]\d+[,:]\d+\)?:?\s*error\b/
];

/** True when the submit carries pasted failure output (any language around it). */
export function hasPastedFailureOutput(userMessage: string): boolean {
  return PASTED_FAILURE_OUTPUT.some((re) => re.test(userMessage));
}

/**
 * A defect report needs something that exists to be broken. On an empty
 * folder (disk fact, not phrasing) `bug_report` cannot hold.
 */
function canHoldDefectReport(occupancy: WorkspaceOccupancy): boolean {
  return occupancy !== "empty";
}

export interface ClassifyUserActClassOptions {
  /**
   * A spec document in the workspace (disk fact). On a sparse tree — a spec
   * and little else — the submit builds from it.
   */
  hasSpecDocument?: boolean;
}

/**
 * Structure + occupancy → act class. The overlay refines it afterwards
 * (`refineActClassSemantic`); without embeddings this is the whole answer,
 * and it is the same answer in every language.
 */
export function classifyUserActClass(
  userMessage: string,
  occupancy: WorkspaceOccupancy,
  options: ClassifyUserActClassOptions = {}
): UserActClass {
  const t = userMessage.trim();
  if (!t) return "ask";
  if (canHoldDefectReport(occupancy) && hasPastedFailureOutput(t)) return "bug_report";
  if (occupancy === "empty") return "greenfield_build";
  if (occupancy === "sparse" && options.hasSpecDocument === true) return "greenfield_build";
  return "bounded_act";
}
