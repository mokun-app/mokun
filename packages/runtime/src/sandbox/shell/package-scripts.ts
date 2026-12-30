/** Which script of the project's own `package.json` a command runs. */

import { stripLeadingEnvAssignments, tokenizeSegment } from "./shell-command-segments.js";
import { skipAssignmentsAndWrappers } from "./shell-string-carriers.js";

/** The JavaScript package managers' verbs that run a script of the project's own `package.json`. */
const SCRIPT_RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);

const NAMED_SCRIPT_VERBS = new Set(["run", "run-script"]);
const OWN_SCRIPT_VERBS = new Set(["test", "start"]);

/** `word verb …` runs a package script (`npm start`, `pnpm run dev`). */
export function runsScript(word: string, verb: string): boolean {
  return SCRIPT_RUNNERS.has(word) && (NAMED_SCRIPT_VERBS.has(verb) || OWN_SCRIPT_VERBS.has(verb));
}

/** The script a single command runs; undefined for any other command. */
export function packageScriptOf(segment: string): string | undefined {
  const tokens = tokenizeSegment(stripLeadingEnvAssignments(segment));
  const [program = "", verb = "", name] = tokens.slice(skipAssignmentsAndWrappers(tokens, 0));
  const word = (program.split("/").pop() ?? program).toLowerCase();
  if (!runsScript(word, verb)) return undefined;
  return NAMED_SCRIPT_VERBS.has(verb) ? name : verb;
}
