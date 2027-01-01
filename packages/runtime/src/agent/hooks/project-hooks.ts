import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import {
  appendNotRun,
  MAX_HOOK_OUTPUT_CHARS,
  type HookRunResult
} from "../../hooks/hook-command.js";
import {
  appendContext,
  invalidMatcherReason,
  toolExecutionFailed,
  toolInput
} from "../../hooks/hook-call-io.js";
import type { MokunHookEvent } from "../../hooks/hooks-config-normalize.js";
import type { ProjectHooksTrustStatus } from "../../hooks/project-hooks-trust.js";
import {
  loadHookSet,
  type LoadedProjectHooks,
  type ProjectHookRunnerOptions
} from "./hook-load.js";
import { runHookGroups, type HookLayer, type LayeredHookGroup } from "./hook-run.js";
import type {
  MokunHookGroupsByEvent,
  MokunProjectHooksConfig,
  HookTrustScope,
  SkillHookGroupsOptions,
  SkillHookSource
} from "./hook-config.js";
import { renderBlockedRefusal } from "../policy/steering-render.js";
import { canonicalJson } from "../../utils/canonical-json.js";
import { SessionStartClock, type DueSessionStart } from "./session-start.js";
import { takeHooksOffNotice } from "./hooks-off-notice.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { attachUiDiff, extractUiDiff } from "../../tools/workspace-write/diff-preview.js";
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
  getProjectHooksPath,
  loadProjectHooks,
  PROJECT_HOOKS_RELATIVE_PATH,
  readProjectHooksJson,
  saveProjectHooksJson,
  type MokunCommandHook,
  type MokunHookGroupsByEvent,
  type MokunHookMatcherGroup,
  type MokunProjectHooksConfig,
  type HookLayerOverrides,
  type HookTrustScope,
  type SkillHookGroupsOptions,
  type SkillHookSource,
  type SkillHookTrustTag
} from "./hook-config.js";

export {
  describeProjectHooks,
  saveTrustedProjectHooksJson,
  switchProjectHook,
  trustHookSource,
  type HookSourceApproval,
  type HookSourceView,
  type ProjectHooksPayload
} from "./hook-sources.js";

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
  /** A hook wants the user to decide; its reason. */
  ask?: string;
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
  /** When this conversation's SessionStart is due. */
  readonly starts = new SessionStartClock();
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
    shared?: LoadedProjectHooks,
    private readonly sessionId?: string
  ) {
    this.loaded = shared ?? loadHookSet(this.workspaceRoot, this.options);
  }

  /** A conversation's runner over the same loaded project hooks. */
  forSession(sessionId: string): ProjectHookRunner {
    return new ProjectHookRunner(this.workspaceRoot, this.options, this.loaded, sessionId);
  }

  /** SessionStart before the first message this conversation sends, else undefined. */
  async startSession(hasHistory: boolean): Promise<HookRunResult | undefined> {
    const due = this.starts.take(hasHistory);
    return due ? this.raiseSessionStart(due) : undefined;
  }

  raiseSessionStart(due: DueSessionStart): Promise<HookRunResult> {
    return this.run("SessionStart", { cwd: this.workspaceRoot, ...due });
  }

  /** How many of the project's hooks are off, the first time the user meets them (`hooks-off-notice.ts`). */
  takeOffNotice(): number | undefined {
    return takeHooksOffNotice(this.workspaceRoot, this.options, this.loaded);
  }

  /** Re-read the project hooks file (every session view sees the result). */
  reload(): void {
    Object.assign(this.loaded, loadHookSet(this.workspaceRoot, this.options));
  }

  private get config(): MokunProjectHooksConfig {
    return this.loaded.config;
  }

  /** Consent state of the config this runner loaded last. */
  trustStatus(): ProjectHooksTrustStatus {
    return this.loaded.trust;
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
    if (!this.skillHooks || this.loaded.allOff) return {};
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
  async preToolUse(
    toolCall: ProviderToolCall,
    signal?: AbortSignal
  ): Promise<PreToolUseStageResult> {
    const pre = await this.run("PreToolUse", toolInput(this.workspaceRoot, toolCall), signal);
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
      ...(pre.ask !== undefined ? { ask: pre.ask } : {}),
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

  /** The reason of a hook that wants the user to decide this call ("" when it gave none). */
  hookAsk(toolCallId: string): string | undefined {
    return this.preVerdicts.get(toolCallId)?.ask;
  }

  /** `onNotRun` hears each problem once per middleware; the model reads it at every call. */
  createMiddleware(onNotRun?: (problems: string[]) => void): ToolMiddleware {
    const told = new Set<string>();
    const tell = (problems: readonly string[]): void => {
      const fresh = [...new Set(problems)].filter((problem) => !told.has(problem));
      if (fresh.length === 0) return;
      fresh.forEach((problem) => told.add(problem));
      onNotRun?.(fresh);
    };
    return (next) => async (toolCall) => {
      let pre = this.preVerdicts.get(toolCall.id);
      if (!pre) {
        // A call that skipped the pre-guard stage (harness-internal browser
        // collection): hooks still gate it, but an `updatedInput` cannot be
        // re-validated here, so it is not applied.
        const fallback = await this.run("PreToolUse", toolInput(this.workspaceRoot, toolCall));
        if (fallback.blocked) {
          tell(fallback.notRun ?? []);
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

      let raw: string;
      try {
        raw = await next(toolCall);
      } finally {
        this.preVerdicts.delete(toolCall.id);
      }
      // The diff for the user ends the result: text added behind it would never reach the model.
      const { clean, uiDiff } = extractUiDiff(raw);
      const withDiff = (text: string): string => (uiDiff ? attachUiDiff(text, uiDiff) : text);
      const output = appendContext(clean, pre.additionalContext);
      const event = toolExecutionFailed(output, toolCall.function.name)
        ? "PostToolUseFailure"
        : "PostToolUse";
      const post = await this.run(
        event,
        {
          ...toolInput(this.workspaceRoot, toolCall),
          tool_response: output.slice(0, MAX_HOOK_OUTPUT_CHARS)
        },
        currentToolCallSignal()
      );
      const notRun = [...(pre.notRun ?? []), ...(post.notRun ?? [])];
      tell(notRun);
      if (post.blocked) {
        const reason = post.reason ?? "blocked by project hook";
        return withDiff(
          appendNotRun(`${output}\n\n[hook blocked continuation: ${reason}]`, notRun)
        );
      }
      return withDiff(appendNotRun(appendContext(output, post.additionalContext), notRun));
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

  async run(
    event: MokunHookEvent,
    input: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<HookRunResult> {
    const groups = await this.groupsFor(event);
    const notRun: string[] = this.newProblems(groups);
    if (groups.length === 0)
      return notRun.length > 0 ? { blocked: false, notRun } : { blocked: false };
    return runHookGroups({
      event,
      input: { ...(this.sessionId ? { session_id: this.sessionId } : {}), ...input },
      groups,
      signal,
      notRun,
      workspaceRoot: this.workspaceRoot,
      loaded: this.loaded,
      reload: () => this.reload()
    });
  }
}
