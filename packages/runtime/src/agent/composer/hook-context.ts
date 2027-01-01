/** What a hook that ran outside a tool call leaves behind: its context for the model, its failure for both sides. */

import type { AgentStore } from "../store/agent-store.js";
import { formatHookList, formatHooksNotRun, type HookRunResult } from "../hooks/project-hooks.js";

/** The system messages of an answered hook; a hook that could not run is also shown to the user. */
export function hookContextOf(
  host: { readonly store: AgentStore },
  result: HookRunResult | undefined
): string[] {
  const out: string[] = [];
  // A hook that could not run at all is never silent (its check did not happen).
  const notRun = formatHooksNotRun(result?.notRun);
  if (notRun) {
    host.store.applyNotice("hook_not_run", { hooks: formatHookList(result?.notRun ?? []) });
    out.push(notRun);
  }
  if (result?.additionalContext) out.push(`[PROJECT HOOK CONTEXT]\n${result.additionalContext}`);
  return out;
}
