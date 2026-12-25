/**
 * The shell airlock: every policy that can refuse a `shell_exec` **at execution
 * time**, in one enumerable table.
 *
 * The one entry is a rule the user configured themselves (`npmIgnoreScripts`).
 * What a command does to the host or the workspace is otherwise not decided
 * from its text: the OS sandbox is the boundary, the ghost snapshot
 * (`shell-governance.ts`) observes the changes, and `/rewind` restores them.
 *
 * The refusal returned here becomes the tool result, and
 * `shell-tool-handlers.ts` returns it through `refuseAsHarness`, which is how
 * the turn budgets learn that the batch never ran.
 */

import { expandShellCommandSegments } from "../../../../sandbox/shell/shell-command-segments.js";
import { withoutGlobalOptions } from "../../../../sandbox/shell/shell-global-options.js";
import { skipAssignmentsAndWrappers } from "../../../../sandbox/shell/shell-string-carriers.js";
import { shellWords } from "../../../../sandbox/shell/shell-words.js";
import { renderBlockedRefusal } from "../../../../agent/policy/steering-render.js";

export interface ShellPolicyOptions {
  /** Tools on the live request: a denied fetch is steered only to those (`sandboxEscalateHint`). */
  offeredTools?: ReadonlySet<string>;
}

export interface ShellPolicyCheck {
  /** Stable id for the table test. */
  id: string;
  /** The refusal message, or null when the command may run. */
  refusal: (command: string) => string | null;
}

const NODE_INSTALLERS: ReadonlySet<string> = new Set(["npm", "pnpm", "yarn", "bun"]);
/** Verbs that install dependencies and so run lifecycle scripts (`rebuild` re-runs them). */
const INSTALL_VERBS: ReadonlySet<string> = new Set([
  "install",
  "i",
  "add",
  "ci",
  "it",
  "cit",
  "install-test",
  "install-ci-test",
  "rebuild",
  "rb"
]);

const baseName = (word: string): string => (word.split("/").pop() ?? word).toLowerCase();

function npmIgnoreScriptsEnabled(): boolean {
  const flag = process.env.MOKUN_NPM_IGNORE_SCRIPTS;
  return flag === "1" || flag === "true";
}

/** The Node package manager's argv behind assignments, wrappers and `corepack`, or null. */
function packageManagerArgv(texts: readonly string[]): readonly string[] | null {
  let at = skipAssignmentsAndWrappers(texts, 0);
  if (texts[at] !== undefined && baseName(texts[at]!) === "corepack") at += 1;
  const argv = texts.slice(at);
  return argv[0] !== undefined && NODE_INSTALLERS.has(baseName(argv[0])) ? argv : null;
}

/** True when the segment installs with a Node package manager and passes no `--ignore-scripts`. */
function isNodeInstallWithoutIgnoreScripts(segment: string): boolean {
  const texts = shellWords(segment).map((word) => word.text);
  const argv = packageManagerArgv(texts);
  if (!argv) return false;
  const program = baseName(argv[0]!);
  let tail = withoutGlobalOptions([program, ...argv.slice(1)]).slice(1);
  if (program === "yarn" && tail[0] === "workspace") tail = tail.slice(2);
  // Bare `yarn` is its install; any other leading option is not a verb.
  const isInstall =
    tail[0] === undefined ? program === "yarn" : INSTALL_VERBS.has(tail[0].toLowerCase());
  return isInstall && !texts.some((text) => text.toLowerCase() === "--ignore-scripts");
}

const MISSING_IGNORE_SCRIPTS = renderBlockedRefusal({
  code: "install_without_ignore_scripts",
  body:
    "`npmIgnoreScripts` mode is enabled in the settings: " +
    "add `--ignore-scripts` to the install command (for example `npm ci --ignore-scripts`). " +
    "The user can switch the setting off when lifecycle scripts are wanted."
});

export const SHELL_POLICY_CHECKS: readonly ShellPolicyCheck[] = [
  {
    id: "npm_ignore_scripts",
    refusal: (command) =>
      npmIgnoreScriptsEnabled() &&
      expandShellCommandSegments(command).some(isNodeInstallWithoutIgnoreScripts)
        ? MISSING_IGNORE_SCRIPTS
        : null
  }
];

export interface ShellPolicyGuardResult {
  blocked: string | null;
}

/** Pre-flight policy check for a shell command. */
export function guardShellPackagePolicies(command: string): ShellPolicyGuardResult {
  for (const check of SHELL_POLICY_CHECKS) {
    const blocked = check.refusal(command);
    if (blocked) return { blocked };
  }
  return { blocked: null };
}

/**
 * The same check for text written to a running task's stdin. Input to an
 * interactive shell/REPL runs line by line, so each line is checked as a command.
 */
export function guardShellStdinPackagePolicies(input: string): ShellPolicyGuardResult {
  for (const line of input.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const guarded = guardShellPackagePolicies(line.trim());
    if (guarded.blocked) return guarded;
  }
  return { blocked: null };
}
