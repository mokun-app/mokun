/**
 * Layer note for user bug reports (reproduce before editing) and the
 * verify-thrash RecoveryMode. Verify evidence is console + evaluate + DOM;
 * screenshots are optional.
 */

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import type { RecoveryModeState } from "./orchestrator/recovery/recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./orchestrator/recovery/recovery-evidence-scope.js";
import { sniffBehavioralVerifyRecipe } from "../tools/browser-verify/behavioral-verify-recipes.js";
import { extractMentionedPaths } from "./slice-orchestrator.js";
import type { TaskHarnessContext } from "./task-harness/task-harness-types.js";
import { isServedSource } from "../tools/workspace/workspace-static-serve.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const NON_HTML_SOURCE_PATH_RE =
  /\.(?:c|cc|cpp|cxx|cs|go|h|hpp|java|js|jsx|kt|kts|mjs|cjs|php|py|rb|rs|swift|ts|tsx|vue|svelte)$/i;

/**
 * When canonical entry sniff misses (e.g. sole root `index.html`), still
 * name an HTML subject for the layer note. Exactly one root `*.html`
 * — never invent a product entry among many.
 */
async function findSoleRootHtmlPath(workspaceRoot: string): Promise<string | undefined> {
  try {
    const entries = await readdir(workspaceRoot, { withFileTypes: true });
    const htmls = entries
      .filter(
        (entry) =>
          entry.isFile() &&
          /\.html?$/i.test(entry.name) &&
          !isServedSource(workspaceRoot, entry.name)
      )
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
    return htmls.length === 1 ? htmls[0] : undefined;
  } catch (error) {
    noteSuppressedError("behavioral-bug-policy.findSoleRootHtmlPath", error, "probe");
    return undefined;
  }
}

async function findMentionedExistingPaths(
  workspaceRoot: string,
  userMessage: string
): Promise<string[]> {
  const existing: string[] = [];
  for (const relativePath of extractMentionedPaths(userMessage)) {
    const absolutePath = path.resolve(workspaceRoot, relativePath);
    const fromRoot = path.relative(workspaceRoot, absolutePath);
    if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) continue;
    try {
      if ((await stat(absolutePath)).isFile()) existing.push(relativePath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") {
        console.warn("[behavioral-bug] mentioned-path stat failed:", error);
      }
    }
  }
  return existing;
}

/**
 * Arm verify-before-edit from the submit snapshot. Bare polish/continue
 * language on an existing tree must not install the write firewall.
 */
export function shouldArmBehavioralVerify(options: {
  userMessage: string;
  taskHarness?: Pick<TaskHarnessContext, "actClass" | "occupancy">;
}): boolean {
  return options.taskHarness?.actClass === "bug_report";
}

/**
 * Dominant voice after FIXATION / VERIFY LOOP CAP — stop thrash, one strategy.
 */
export function buildVerifyThrashRecoveryMode(options?: {
  ladderSatisfied?: boolean;
  htmlPath?: string;
}): RecoveryModeState {
  if (options?.ladderSatisfied) {
    return {
      kind: "verify_thrash",
      summary:
        "Browser verify hit FIXATION/LOOP CAP while web smoke already passed. Do not claim the auto-assert is still blocking Done.",
      requiredNextAction: "finish_with_done",
      exitCondition: "final user-facing answer delivered without another identical verify loop",
      forbiddenPatterns: [
        "re-running the same workspace_browser_verify asserts",
        "cannot claim complete solely because auto-recipe thrash"
      ],
      allowedToolFamilies: ["final answer"],
      ...(options.htmlPath ? { subjectPaths: [options.htmlPath] } : {}),
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.verifyFixationThrash
    };
  }
  const htmlPath = options?.htmlPath;
  return {
    kind: "verify_thrash",
    summary: htmlPath
      ? `Browser verify is thrashing on \`${htmlPath}\`. Read the page source before more verify or edits.`
      : "Browser verify is thrashing on the same failure. Read the script source before more verify or edits.",
    requiredNextAction: "repair_current_file",
    exitCondition: "the page source is read with workspace_read, then the file is repaired",
    forbiddenPatterns: [
      "identical workspace_browser_verify retries",
      "another workspace_browser_verify before reading the script source"
    ],
    allowedToolFamilies: ["read", "repair edit"],
    suggestedTools: htmlPath ? ["workspace_read"] : ["workspace_read"],
    ...(htmlPath ? { subjectPaths: [htmlPath] } : {}),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.verifyFixationThrash
  };
}

export async function prepareBehavioralBugRecovery(options: {
  workspaceRoot: string;
  userMessage: string;
  taskHarness?: Pick<TaskHarnessContext, "actClass" | "occupancy">;
}): Promise<{ prompt: string } | null> {
  if (!shouldArmBehavioralVerify(options)) return null;
  const mentionedPaths = await findMentionedExistingPaths(
    options.workspaceRoot,
    options.userMessage
  );
  const mentionedHtmlPath = mentionedPaths.find(
    (candidate) => /\.html?$/i.test(candidate) && !isServedSource(options.workspaceRoot, candidate)
  );
  const mentionedNonHtmlSource = mentionedPaths.some((candidate) =>
    NON_HTML_SOURCE_PATH_RE.test(candidate)
  );
  const sourceSubjectWins = !mentionedHtmlPath && mentionedNonHtmlSource;
  const recipe = sourceSubjectWins
    ? undefined
    : await sniffBehavioralVerifyRecipe({
        workspaceRoot: options.workspaceRoot,
        changedFiles: []
      });
  const htmlPath =
    mentionedHtmlPath ??
    (sourceSubjectWins
      ? undefined
      : (recipe?.htmlPath ?? (await findSoleRootHtmlPath(options.workspaceRoot))));
  const htmlHint = htmlPath ? ` Prefer html_path \`${htmlPath}\`.` : "";
  // Only an HTML subject owns the browser verification ladder. Other projects
  // reproduce through their own runner without a stack-specific tool.
  const modeHint = htmlPath
    ? 'Reproduce with workspace_browser_verify (console errors + explicit clicks/fill/evaluate) or the `browser` pane. Screenshots are optional — if the user attached one, use it; only call mode:"inspect" when vision is available and a pixel check helps. Do not re-open the file via shell python/node for static analysis.'
    : "Reproduce the reported behavior with the project's own runner (tests, CLI invocation, or script) via shell_exec or workspace_verify_project; do not assume a browser or a particular stack.";
  const prompt = [
    "[BEHAVIORAL BUG REPORT]",
    `${modeHint}${htmlHint}`,
    htmlPath
      ? "Reproduce the reported behavior before editing. Inspect the failing state, then edit the originating logic rather than guessing from labels or bindings."
      : "Reproduce the reported behavior before editing with the project's own runner. Inspect the failing state, then edit the originating logic and rerun that same reproduction.",
    htmlPath
      ? "Supply explicit clicks/fill/evaluate for the reported bug — do not rely on auto-merged structural recipes alone."
      : "Use the project's existing tests, CLI, or script; do not introduce a browser workflow or assume a framework.",
    "Empty pages: use seed_evaluate before load asserts, or put content checks in post_click_evaluate.",
    "After the edit, rerun the same interaction. Do not claim fixed or verified unless that behavioral check passes."
  ].join("\n");
  return { prompt };
}
