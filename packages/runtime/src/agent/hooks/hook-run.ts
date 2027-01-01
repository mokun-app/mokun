// Runs the hook groups of one event in order and merges what they answer.
import {
  runCommandHook,
  type HookRunResult,
  type HookSpawnMode
} from "../../hooks/hook-command.js";
import { matches } from "../../hooks/hook-call-io.js";
import { changedHookScriptReason } from "../../hooks/hook-script-refs.js";
import type { MokunHookEvent } from "../../hooks/hooks-config-normalize.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { claudeHookCalls, type ClaudeHookCall } from "./claude-hook-io.js";
import type { MokunCommandHook, MokunHookMatcherGroup } from "./hook-config.js";
import type { LoadedProjectHooks } from "./hook-load.js";

/** Where a hook group came from; only `user` (managed + user files) may grant `allow`. */
export type HookLayer = "user" | "project" | "imported" | "skill";

export interface LayeredHookGroup {
  group: MokunHookMatcherGroup;
  layer: HookLayer;
}

/** What the hooks that ran so far answered. */
interface MergedAnswer {
  allow: boolean;
  ask: string | undefined;
  updatedInput: Record<string, unknown> | undefined;
  additionalContext: string;
  systemMessage: string;
}

/** The answer of a run no hook blocked. */
function passedHookResult(merged: MergedAnswer, notRun: string[]): HookRunResult {
  const { allow, ask, updatedInput, additionalContext, systemMessage } = merged;
  return {
    blocked: false,
    ...(allow && ask === undefined ? { allow: true } : {}),
    ...(ask !== undefined ? { ask } : {}),
    ...(updatedInput ? { updatedInput } : {}),
    ...(additionalContext.trim() ? { additionalContext: additionalContext.trim() } : {}),
    ...(systemMessage.trim() ? { systemMessage: systemMessage.trim() } : {}),
    ...(notRun.length > 0 ? { notRun } : {})
  };
}

export interface HookGroupsRun {
  event: MokunHookEvent;
  input: Record<string, unknown>;
  groups: readonly LayeredHookGroup[];
  /** Problems found before the first hook; hooks that cannot run are added. */
  notRun: string[];
  workspaceRoot: string;
  /** Read per hook: a reload replaces the pinned scripts in place. */
  loaded: LoadedProjectHooks;
  reload: () => void;
  /** Aborted when the user stops the run: the hook's process ends with it. */
  signal?: AbortSignal | undefined;
}

/**
 * Skill hooks run inside the agent's shell sandbox (`skill-hook-spawn.ts`);
 * repository / imported hooks keep their own consent and a host spawn
 * without credentials; only the user's own files get the full environment.
 */
function spawnModeOf({ group, layer }: LayeredHookGroup): HookSpawnMode {
  if (group.skillTrust !== undefined) return "skill-sandbox";
  return layer === "user" ? "user-host" : "project-host";
}

/** One hook on one payload; a rewrite comes back as Mokun arguments. */
async function runOnce(
  run: HookGroupsRun,
  hook: MokunCommandHook,
  source: LayeredHookGroup,
  call: ClaudeHookCall
): Promise<HookRunResult> {
  const started = runCommandHook(
    hook,
    run.workspaceRoot,
    call.input,
    spawnModeOf(source),
    run.signal
  );
  if (hook.async === true) {
    void started.catch((error: unknown) => noteSuppressedError("hook-run.async", error, "probe"));
    return { blocked: false };
  }
  const result = await started;
  if (!result.updatedInput || !call.restore) return result;
  const updatedInput = call.restore(result.updatedInput);
  if (updatedInput) return { ...result, updatedInput };
  const { updatedInput: _dropped, allow: _withdrawn, ...rest } = result;
  const problem = `the changed input of a hook does not fit this call and was not used: ${hook.command}`;
  return { ...rest, notRun: [...(result.notRun ?? []), problem] };
}

/** Folds one answer in; true when the input the next hook sees has changed. */
function mergeAnswer(
  merged: MergedAnswer,
  result: HookRunResult,
  event: MokunHookEvent,
  layer: HookLayer
): boolean {
  if (result.additionalContext) merged.additionalContext += `${result.additionalContext}\n`;
  if (result.systemMessage) merged.systemMessage += `${result.systemMessage}\n`;
  if (event !== "PreToolUse") return false;
  merged.ask ??= result.ask;
  // An allow covers only the input its own hook saw: any rewrite
  // withdraws it, and a user-layer hook re-grants it for its own result.
  if (result.updatedInput) merged.allow = false;
  if (result.allow && layer === "user") merged.allow = true;
  if (!result.updatedInput) return false;
  merged.updatedInput = result.updatedInput;
  return true;
}

export async function runHookGroups(run: HookGroupsRun): Promise<HookRunResult> {
  const { event, groups, notRun, workspaceRoot, loaded } = run;
  const merged: MergedAnswer = {
    allow: false,
    ask: undefined,
    updatedInput: undefined,
    additionalContext: "",
    systemMessage: ""
  };
  let current: Record<string, unknown> = { ...run.input, hook_event_name: event };
  const withheld = new Set<HookLayer>();

  for (const source of groups) {
    const { group, layer } = source;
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
        run.reload();
        break;
      }
      const calls: ClaudeHookCall[] =
        group.dialect === "claude" ? claudeHookCalls(current, workspaceRoot) : [{ input: current }];
      for (const call of calls) {
        const result = await runOnce(run, hook, source, call);
        notRun.push(...(result.notRun ?? []));
        if (result.blocked) return notRun.length > 0 ? { ...result, notRun } : result;
        if (event === "PreToolUse" && hook.failClosed === true && result.notRun?.length) {
          return { blocked: true, reason: "a fail-closed hook did not complete", notRun };
        }
        // Later hooks see the input the earlier ones produced.
        if (mergeAnswer(merged, result, event, layer)) {
          current = {
            ...current,
            tool_input: merged.updatedInput,
            tool_input_raw: JSON.stringify(merged.updatedInput)
          };
        }
      }
    }
  }

  return passedHookResult(merged, notRun);
}
