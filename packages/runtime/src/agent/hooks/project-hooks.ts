import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import {
  appendNotRun,
  MAX_HOOK_OUTPUT_CHARS,
  runCommandHook,
  type HookRunResult
} from "../../hooks/hook-command.js";
import {
  appendContext,
  invalidMatcherReason,
  toolExecutionFailed,
  matches,
  toolInput
} from "../../hooks/hook-call-io.js";
import { changedHookScriptReason } from "../../hooks/hook-script-refs.js";
import type { MokunHookEvent } from "../../hooks/hooks-config-normalize.js";
import {
  IMPORTED_HOOKS_TRUST_STORE,
  pinnedHookScripts,
  resolveProjectHooksTrust,
  type ProjectHooksTrustStatus
} from "../../hooks/project-hooks-trust.js";
import { loadImportedClaudeHooks, loadTrustedLayerHooks } from "./hook-layers.js";
import {
  getProjectHooksPath,
  layerPaths,
  loadProjectHooks,
  WITHHELD_CONFIG,
  type MokunHookGroupsByEvent,
  type MokunHookMatcherGroup,
  type MokunProjectHooksConfig,
  type HookLayerOverrides,
  type HookTrustScope,
  type SkillHookGroupsOptions,
  type SkillHookSource
} from "./hook-config.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import { canonicalJson } from "../../utils/canonical-json.js";
import { LruMap } from "../../utils/lru-map.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

export { formatHookList, formatHooksNotRun, type HookRunResult } from "../../hooks/hook-command.js";
export {
  MOKUN_HOOK_EVENTS,
  normalizeHooksConfig,
  type MokunHookEvent
} from "../../hooks/hooks-config-normalize.js";
export {
  DEFAULT_PROJECT_HOOKS_JSON,
  describeProjectHooks,
  getProjectHooksPath,
  loadProjectHooks,
  PROJECT_HOOKS_RELATIVE_PATH,
  readProjectHooksJson,
  saveProjectHooksJson,
  saveTrustedProjectHooksJson,
  trustImportedHooks,
  type MokunCommandHook,
  type MokunHookGroupsByEvent,
  type MokunHookMatcherGroup,
  type MokunProjectHooksConfig,
  type HookLayerOverrides,
  type HookTrustScope,
  type ProjectHooksPayload,
  type SkillHookGroupsOptions,
  type SkillHookSource,
  type SkillHookTrustTag
} from "./hook-config.js";

/** What the PreToolUse stage hands the guard spine for one call. */
export interface PreToolUseStageResult {
  /** The call to validate and run — its arguments replaced when a hook sent `updatedInput`. */
  call: ProviderToolCall;
  /** Set when a hook blocked the call: the hook's own reason and the hooks that could not run. */
  blocked?: PreToolUseBlock;
  updated?: boolean;
}

export interface PreToolUseBlock {
  /** The user hook's output, verbatim. */
  reason: string;
  notRun?: string[];
}

/** The one sentence a PreToolUse block is answered with; the caller adds the refusal head. */
export function preToolUseBlockBody(toolName: string, block: PreToolUseBlock): string {
  return appendNotRun(`The PreToolUse hook refused \`${toolName}\`: ${block.reason}`, block.notRun);
}

interface PreToolUseVerdict {
  allow: boolean;
  /** The arguments the allowing hook judged; an allow never carries over to other arguments. */
  allowedArguments?: string;
  additionalContext?: string;
  notRun?: string[];
}

/** Two argument texts are the same call when they parse to equal JSON; an unparseable side is never equal. */
function sameArguments(final: string, judged: string | undefined): boolean {
  if (judged === undefined) return false;
  try {
    return canonicalJson(JSON.parse(final)) === canonicalJson(JSON.parse(judged));
  } catch (error) {
    noteSuppressedError("project-hooks.sameArguments", error, "probe");
    return false;
  }
}

/** Where a hook group came from; only `user` (managed + user files) may grant `allow`. */
type HookLayer = "user" | "project" | "imported" | "skill";

interface LayeredHookGroup {
  group: MokunHookMatcherGroup;
  layer: HookLayer;
}

export interface ProjectHookRunnerOptions extends HookLayerOverrides {
  /** Mokun's global config dir — where the user's hooks consent lives. */
  configDir: string;
}

/** Every hook file as loaded and its consent — shared by every session view. */
interface LoadedProjectHooks {
  config: MokunProjectHooksConfig;
  trust: ProjectHooksTrustStatus;
  /** Managed + user files (outside every workspace): run without a consent record. */
  layers: MokunProjectHooksConfig[];
  /** Imported Claude hooks — run only when `importedTrust` is `trusted`. */
  imported: MokunProjectHooksConfig;
  importedTrust: ProjectHooksTrustStatus;
  /** Script digests the consented project / imported hooks run (re-checked per run). */
  pinnedScripts: Record<string, string>;
  /** Problems already shown to the model for this load; a reload shows them again. */
  reportedProblems: Set<string>;
}

/**
 * Calls whose PreToolUse verdict is held at once: a batch's calls are consumed
 * within that batch, so only the latest few can still be live.
 * @provenance cap
 */
export const MAX_HELD_PRE_VERDICTS = 256;

/**
 * Runs project hooks (repo `.mokun/hooks.json`, user-approved) and the hooks
 * of a conversation's active skills. An instance is one conversation's view:
 * the loaded project config is shared ({@link forSession}), the skill-hook
 * source is the conversation's own — another chat's skills never run here.
 */
export class ProjectHookRunner {
  private readonly loaded: LoadedProjectHooks;
  private skillHooks: SkillHookSource | null = null;
  /**
   * PreToolUse verdicts held between the pre-guard stage and execution, by call
   * id. A call a guard stops afterwards never reaches the middleware that
   * consumes its verdict: the stopping site releases it ({@link discard}); the
   * cap only backs paths without an end signal, and a verdict that dropped out
   * is rerun by the middleware.
   */
  private readonly preVerdicts = new LruMap<string, PreToolUseVerdict>(MAX_HELD_PRE_VERDICTS);

  constructor(
    private readonly workspaceRoot: string,
    private readonly options: ProjectHookRunnerOptions,
    shared?: LoadedProjectHooks
  ) {
    this.loaded = shared ?? this.load();
  }

  /** A conversation's runner over the same loaded project hooks. */
  forSession(): ProjectHookRunner {
    return new ProjectHookRunner(this.workspaceRoot, this.options, this.loaded);
  }

  /** Re-read the project hooks file (every session view sees the result). */
  reload(): void {
    Object.assign(this.loaded, this.load());
  }

  private get config(): MokunProjectHooksConfig {
    return this.loaded.config;
  }

  /** Consent state of the config this runner loaded last. */
  trustStatus(): ProjectHooksTrustStatus {
    return this.loaded.trust;
  }

  /**
   * The file on disk only runs when the user approved exactly this content
   * (`project-hooks-trust.ts`); otherwise the runner enforces no project
   * hooks. Skill hooks have their own per-package consent (`SkillHookSource`).
   */
  private load(): LoadedProjectHooks {
    const onDisk = loadProjectHooks(this.workspaceRoot);
    const trust = resolveProjectHooksTrust(this.options.configDir, this.workspaceRoot, onDisk);
    const runnable = trust.state === "trusted" || trust.state === "inactive";
    if (!runnable) {
      console.warn(
        `[hooks] ${getProjectHooksPath(this.workspaceRoot)} is ${trust.state === "changed" ? "changed since the user approved it" : "not approved by the user"}; ` +
          "project hooks stay off until it is saved from Mokun's Project Hooks settings"
      );
    }
    const paths = layerPaths(this.options.configDir, this.workspaceRoot, this.options);
    const imported = loadImportedClaudeHooks(paths);
    const importedTrust = resolveProjectHooksTrust(
      this.options.configDir,
      this.workspaceRoot,
      imported.config,
      IMPORTED_HOOKS_TRUST_STORE
    );
    if (importedTrust.state === "untrusted" || importedTrust.state === "changed") {
      console.warn(
        `[hooks] hooks imported from ${imported.sources.join(", ")} stay off until the user approves them in Project Hooks settings`
      );
    }
    const config = runnable ? onDisk : WITHHELD_CONFIG;
    const importedConfig = importedTrust.state === "trusted" ? imported.config : WITHHELD_CONFIG;
    return {
      config,
      trust,
      layers: loadTrustedLayerHooks(paths),
      imported: importedConfig,
      importedTrust,
      pinnedScripts: {
        ...pinnedHookScripts(config, this.workspaceRoot),
        ...pinnedHookScripts(importedConfig, this.workspaceRoot)
      },
      reportedProblems: new Set()
    };
  }

  /**
   * Hooks of active skills, read on every run. They do not depend on the
   * project hooks file (repo-controlled) or its consent. Fail closed: each
   * group runs only when tagged and `source.verify` confirms the user approved
   * that exact skill package for this workspace.
   */
  setSkillHookSource(source: SkillHookSource | null): void {
    this.skillHooks = source;
  }

  /**
   * Resolve skill-hook consent now (re-checks the live packages and asks the
   * user about a newly active, unapproved skill) — called when a skill is
   * activated (`load_skill`, `/skill`), before its section is rendered, so the
   * section already reflects the answer.
   */
  async prepareSkillHooks(): Promise<void> {
    await this.skillGroups({ recheck: true });
  }

  private skillTrustScope(): HookTrustScope {
    return { workspaceRoot: this.workspaceRoot, configDir: this.options.configDir };
  }

  private async skillGroups(options?: SkillHookGroupsOptions): Promise<MokunHookGroupsByEvent> {
    if (!this.skillHooks) return {};
    try {
      return await this.skillHooks.groups(this.skillTrustScope(), options);
    } catch (error) {
      console.warn(`[hooks] skill hook groups unavailable: ${unknownErrorMessage(error)}`);
      return {};
    }
  }

  /**
   * Managed → user → project → imported Claude hooks → active skills, each
   * tagged with its layer. Only the user's own layers (managed + user files,
   * outside every workspace) may answer `allow`; repository, imported, plugin
   * and skill hooks may block, never grant.
   */
  private async groupsFor(event: MokunHookEvent): Promise<LayeredHookGroup[]> {
    const fileGroups = (config: MokunProjectHooksConfig, layer: HookLayer) =>
      (config.enabled === true ? (config.hooks?.[event] ?? []) : []).map((group) => ({
        group,
        layer
      }));
    const project = [
      ...this.loaded.layers.flatMap((config) => fileGroups(config, "user")),
      ...fileGroups(this.config, "project"),
      ...fileGroups(this.loaded.imported, "imported")
    ];
    const source = this.skillHooks;
    if (!source) return project;
    const scope = this.skillTrustScope();
    const skillGroups = ((await this.skillGroups())[event] ?? [])
      .filter((group) => group.skillTrust !== undefined && source.verify(group.skillTrust, scope))
      .map((group) => ({ group, layer: "skill" as const }));
    return [...project, ...skillGroups];
  }

  /**
   * PreToolUse for one call, run BEFORE the pre-guards (`PreToolUseHookStage`
   * callers: the loop's guard spine and the sub-agent runner) so a hook's
   * `updatedInput` is validated by every guard like any model call. The
   * verdict is held for the call id: the permission middleware reads `allow`
   * ({@link hookAllowed}), this runner's middleware appends the context.
   */
  async preToolUse(toolCall: ProviderToolCall): Promise<PreToolUseStageResult> {
    const pre = await this.run("PreToolUse", toolInput(this.workspaceRoot, toolCall));
    if (pre.blocked) {
      return {
        call: toolCall,
        blocked: {
          reason: pre.reason ?? "blocked by a PreToolUse hook",
          ...(pre.notRun ? { notRun: pre.notRun } : {})
        }
      };
    }
    const call = pre.updatedInput
      ? {
          ...toolCall,
          function: { ...toolCall.function, arguments: JSON.stringify(pre.updatedInput) }
        }
      : toolCall;
    this.preVerdicts.set(toolCall.id, {
      allow: pre.allow === true,
      ...(pre.allow === true ? { allowedArguments: call.function.arguments } : {}),
      ...(pre.additionalContext ? { additionalContext: pre.additionalContext } : {}),
      ...(pre.notRun ? { notRun: pre.notRun } : {})
    });
    return { call, ...(pre.updatedInput ? { updated: true } : {}) };
  }

  /** Release the verdict of a call that was stopped before it reached the middleware. */
  discard(toolCallId: string): void {
    this.preVerdicts.delete(toolCallId);
  }

  /** A PreToolUse hook answered `allow` for this call (read by the permission middleware). */
  hookAllowed(toolCallId: string, finalArguments?: string): boolean {
    const verdict = this.preVerdicts.get(toolCallId);
    if (verdict?.allow !== true) return false;
    return finalArguments === undefined || sameArguments(finalArguments, verdict.allowedArguments);
  }

  createMiddleware(): ToolMiddleware {
    return (next) => async (toolCall) => {
      let pre = this.preVerdicts.get(toolCall.id);
      if (!pre) {
        // A call that skipped the pre-guard stage (harness-internal browser
        // collection): hooks still gate it, but an `updatedInput` cannot be
        // re-validated here, so it is not applied.
        const fallback = await this.run("PreToolUse", toolInput(this.workspaceRoot, toolCall));
        if (fallback.blocked) {
          return renderBlockedRefusal({
            code: "pre_tool_use_hook",
            body: preToolUseBlockBody(toolCall.function.name, {
              reason: fallback.reason ?? "blocked by a PreToolUse hook",
              ...(fallback.notRun ? { notRun: fallback.notRun } : {})
            })
          });
        }
        pre = {
          allow: false,
          ...(fallback.additionalContext ? { additionalContext: fallback.additionalContext } : {}),
          ...(fallback.notRun ? { notRun: fallback.notRun } : {})
        };
      }

      let output: string;
      try {
        output = await next(toolCall);
      } finally {
        this.preVerdicts.delete(toolCall.id);
      }
      output = appendContext(output, pre.additionalContext);
      const event = toolExecutionFailed(output, toolCall.function.name)
        ? "PostToolUseFailure"
        : "PostToolUse";
      const post = await this.run(event, {
        ...toolInput(this.workspaceRoot, toolCall),
        tool_response: output.slice(0, MAX_HOOK_OUTPUT_CHARS)
      });
      const notRun = [...(pre.notRun ?? []), ...(post.notRun ?? [])];
      if (post.blocked) {
        return appendNotRun(
          `${output}\n\n[hook blocked continuation: ${post.reason ?? "blocked by project hook"}]`,
          notRun
        );
      }
      return appendNotRun(appendContext(output, post.additionalContext), notRun);
    };
  }

  /** Config problems that switch hooks off silently, shown once per load. */
  private newProblems(groups: readonly LayeredHookGroup[]): string[] {
    const found = [
      this.loaded.config.loadError,
      ...groups.map(({ group }) => invalidMatcherReason(group.matcher))
    ];
    return found.filter((problem): problem is string => {
      if (!problem || this.loaded.reportedProblems.has(problem)) return false;
      this.loaded.reportedProblems.add(problem);
      return true;
    });
  }

  async run(event: MokunHookEvent, input: Record<string, unknown>): Promise<HookRunResult> {
    const groups = await this.groupsFor(event);
    const notRun: string[] = this.newProblems(groups);
    if (groups.length === 0)
      return notRun.length > 0 ? { blocked: false, notRun } : { blocked: false };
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
            ? changedHookScriptReason(hook, this.workspaceRoot, this.loaded.pinnedScripts)
            : undefined;
        if (changed) {
          notRun.push(changed);
          withheld.add(layer);
          this.reload();
          break;
        }
        const result = await runCommandHook(
          hook,
          this.workspaceRoot,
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

    return {
      blocked: false,
      ...(allow ? { allow: true } : {}),
      ...(updatedInput ? { updatedInput } : {}),
      ...(additionalContext.trim() ? { additionalContext: additionalContext.trim() } : {}),
      ...(systemMessage.trim() ? { systemMessage: systemMessage.trim() } : {}),
      ...(notRun.length > 0 ? { notRun } : {})
    };
  }
}
