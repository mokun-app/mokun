// Runs the hook groups of one event in order and merges what they answer.
import { runCommandHook, type HookRunResult } from "../../hooks/hook-command.js";
import { matches } from "../../hooks/hook-call-io.js";
import { changedHookScriptReason } from "../../hooks/hook-script-refs.js";
import type { MokunHookEvent } from "../../hooks/hooks-config-normalize.js";
import type { MokunHookMatcherGroup } from "./hook-config.js";
import type { LoadedProjectHooks } from "./hook-load.js";

/** Where a hook group came from; only `user` (managed + user files) may grant `allow`. */
export type HookLayer = "user" | "project" | "imported" | "skill";

export interface LayeredHookGroup {
  group: MokunHookMatcherGroup;
  layer: HookLayer;
}

/** The answer of a run no hook blocked. */
function passedHookResult(merged: {
  allow: boolean;
  updatedInput: Record<string, unknown> | undefined;
  additionalContext: string;
  systemMessage: string;
  notRun: string[];
}): HookRunResult {
  const { allow, updatedInput, additionalContext, systemMessage, notRun } = merged;
  return {
    blocked: false,
    ...(allow ? { allow: true } : {}),
    ...(updatedInput ? { updatedInput } : {}),
    ...(additionalContext.trim() ? { additionalContext: additionalContext.trim() } : {}),
    ...(systemMessage.trim() ? { systemMessage: systemMessage.trim() } : {}),
    ...(notRun.length > 0 ? { notRun } : {})
  };
}

export async function runHookGroups(args: {
  event: MokunHookEvent;
  input: Record<string, unknown>;
  groups: readonly LayeredHookGroup[];
  /** Problems found before the first hook; hooks that cannot run are added. */
  notRun: string[];
  workspaceRoot: string;
  /** Read per hook: a reload replaces the pinned scripts in place. */
  loaded: LoadedProjectHooks;
  reload: () => void;
}): Promise<HookRunResult> {
  const { event, input, groups, notRun, workspaceRoot, loaded, reload } = args;
  let additionalContext = "";
  let systemMessage = "";
  let allow = false;
  let updatedInput: Record<string, unknown> | undefined;
  let current = input;
  const withheld = new Set<HookLayer>();

  for (const { group, layer } of groups) {
    if (withheld.has(layer) || !matches(group.matcher, event, current)) continue;
    for (const hook of group.hooks ?? []) {
      if (hook.type !== "command" || !hook.command.trim()) continue;
      // A consented repository / imported hook runs only while the scripts
      // it calls still have the approved content; otherwise its layer is
      // withheld (reload → `changed`) until the user approves it again.
      const changed =
        layer === "project" || layer === "imported"
          ? changedHookScriptReason(hook, workspaceRoot, loaded.pinnedScripts)
          : undefined;
      if (changed) {
        notRun.push(changed);
        withheld.add(layer);
        reload();
        break;
      }
      const result = await runCommandHook(
        hook,
        workspaceRoot,
        { ...current, hook_event_name: event },
        // Skill hooks run inside the agent's shell sandbox (`skill-hook-spawn.ts`);
        // repository / imported hooks keep their own consent and a host spawn
        // without credentials; only the user's own files get the full environment.
        group.skillTrust !== undefined
          ? "skill-sandbox"
          : layer === "user"
            ? "user-host"
            : "project-host"
      );
      notRun.push(...(result.notRun ?? []));
      if (result.blocked) return notRun.length > 0 ? { ...result, notRun } : result;
      if (event === "PreToolUse" && hook.failClosed === true && result.notRun?.length) {
        return { blocked: true, reason: "a fail-closed hook did not complete", notRun };
      }
      if (result.additionalContext) additionalContext += `${result.additionalContext}\n`;
      if (result.systemMessage) systemMessage += `${result.systemMessage}\n`;
      if (event === "PreToolUse") {
        // An allow covers only the input its own hook saw: any rewrite
        // withdraws it, and a user-layer hook re-grants it for its own result.
        if (result.updatedInput) allow = false;
        if (result.allow && layer === "user") allow = true;
        if (result.updatedInput) {
          // Later hooks see the input the earlier ones produced.
          updatedInput = result.updatedInput;
          current = {
            ...current,
            tool_input: updatedInput,
            tool_input_raw: JSON.stringify(updatedInput)
          };
        }
      }
    }
  }

  return passedHookResult({ allow, updatedInput, additionalContext, systemMessage, notRun });
}
