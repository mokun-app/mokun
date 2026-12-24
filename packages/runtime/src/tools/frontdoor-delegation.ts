/**
 * The seam where a canonical code-mode frontdoor runs a legacy handler.
 *
 * `shell_task`, `session`, `web_fetch` (mode collect/scrape) and `workspace_read`
 * (view skeleton) execute through handlers that keep their legacy names on the
 * chat surface, where those names are offered. A malformed call a frontdoor
 * delegates must not hand the model an error naming a tool it was never
 * offered ("shell_read requires task_id"), so every delegation runs through
 * `runFrontdoorDelegate`, which restates the legacy name in the error as the
 * frontdoor call shape that reached it ("shell_task action=read requires
 * task_id"). Successful output is never rewritten — it may carry user data.
 *
 * `code-wire-vocabulary.inventory.test.ts` exempts a handler's own error that
 * names its tool only when that tool is not delegated from code, or when this
 * table restates it.
 */

import { isToolResultFailure } from "./tool-result/tool-result-outcome.js";
import { ARTIFACT_FRONTDOOR } from "./artifact/artifact-actions.js";
import { SESSION_FRONTDOOR } from "./session-actions.js";
import { SHELL_TASK_FRONTDOOR } from "./shell/shell-task-actions.js";
import { NAVIGATE_FRONTDOOR } from "./tool-selectors.js";
import { escapeRegExp } from "../utils/literal-string.js";

/** The frontdoors whose selector argument picks a legacy handler; each resolves through `resolveFrontdoorName`. */
export const FRONTDOOR_SELECTORS = [
  SHELL_TASK_FRONTDOOR,
  SESSION_FRONTDOOR,
  NAVIGATE_FRONTDOOR,
  ARTIFACT_FRONTDOOR
];

/** Legacy handler → the frontdoor call shape that delegates to it. */
export const FRONTDOOR_DELEGATES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    FRONTDOOR_SELECTORS.flatMap((front) =>
      Object.entries(front.handlers).map(([selector, legacy]) => [
        legacy,
        `${front.tool} ${front.keys[0]}=${selector}`
      ])
    )
  ),
  web_collect: "web_fetch mode=collect",
  web_scrape: "web_fetch mode=scrape",
  workspace_read_skeleton: "workspace_read view=skeleton",
  workspace_glob: "workspace_ls pattern=…"
};

/** Restate `legacyName` in a delegated error as its frontdoor call shape. */
export function rewriteDelegatedLegacyError(text: string, legacyName: string): string {
  const shape = FRONTDOOR_DELEGATES[legacyName];
  if (!shape) return text;
  return text.replace(new RegExp(`\\b${escapeRegExp(legacyName)}\\b`, "gu"), shape);
}

/**
 * Run a legacy handler on behalf of its frontdoor. Thrown errors and failure
 * results come back in the frontdoor's vocabulary; success passes through.
 */
export async function runFrontdoorDelegate<T extends string | null>(
  legacyName: string,
  run: () => Promise<T>
): Promise<T> {
  let output: T;
  try {
    output = await run();
  } catch (error) {
    if (error instanceof Error) {
      error.message = rewriteDelegatedLegacyError(error.message, legacyName);
    }
    throw error;
  }
  if (typeof output === "string" && isToolResultFailure(output)) {
    return rewriteDelegatedLegacyError(output, legacyName) as T;
  }
  return output;
}
