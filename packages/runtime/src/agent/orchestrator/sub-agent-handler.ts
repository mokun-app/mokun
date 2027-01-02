import { allowUserStop } from "../sub-agent/sub-agent-user-stop.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { appendParentMessage } from "../sub-agent/sub-agent-executor.js";
import type {
  ModelSelectionResult,
  SubAgentRunObserver,
  ToolDescriptor
} from "../sub-agent/types.js";
import type { AgentEventEmitter } from "../events.js";
import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import { readSubAgentContextFiles } from "../sub-agent/sub-agent-context-files.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ProjectHookRunner } from "../hooks/project-hooks.js";
import type { SubAgentMergeTarget } from "../sub-agent/sub-agent-worktree-merge.js";
import type { SubAgentDefinition } from "../sub-agent/agent-definitions.js";
import {
  parseSpawnSubAgentArgs,
  parseSubAgentTaskArgs,
  type SpawnSubAgentArgs
} from "../../skills/sub-agent-tool-args.js";
import type { ResolveCapabilityCall } from "./capability-call-admission.js";
import {
  formatRoster,
  plain,
  requestedAgentType,
  servedOnText,
  unknownAgentMessage,
  type SubAgentBackgroundReport,
  type SubAgentCallContext,
  type SubAgentCallResult
} from "./sub-agent-run-report.js";
import type { SubAgentModelServing } from "../sub-agent/sub-agent-model-pick.js";
import {
  claimResult,
  lookupEntry,
  pendingBackgroundEntries,
  rememberEntry,
  takeBackgroundReports,
  waitForFirstReports,
  type SubAgentEntries
} from "./sub-agent-entries.js";
import {
  executeSubAgentRun,
  type RunLanes,
  type SubAgentRunHost
} from "./sub-agent-run-execute.js";
import {
  createSpawnSession,
  resolveSpawnServing,
  type SpawnSessionHost
} from "./sub-agent-spawn-session.js";
import {
  announceRun,
  forwardProgress,
  refreshRunConfig,
  settleRun,
  watchOutsideText,
  type SubAgentEntry
} from "./sub-agent-run-lifecycle.js";

export { parseSpawnSubAgentArgs } from "../../skills/sub-agent-tool-args.js";

/**
 * Owns every sub-agent of one orchestrator: spawn, resume by message, queued
 * messages into running agents, background runs and their unseen reports, and
 * the per-endpoint concurrency limit shared by foreground and background runs.
 */
export class SubAgentHandler {
  private readonly entries: SubAgentEntries = new Map();
  private readonly runLanes: RunLanes = new Map();

  constructor(
    private readonly orchestratorId: string,
    private readonly eventEmitter: AgentEventEmitter,
    private readonly gateway: ProviderGateway | OpenAICompatibleGateway,
    private readonly modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>,
    private subAgentTools: ToolDescriptor[] | undefined,
    private readonly workspaceRoot: string = process.cwd(),
    private readonly getMaxPromptTokens?: () => number | undefined,
    private readonly gatewayForRole?: (
      role: ModelRole
    ) => ProviderGateway | OpenAICompatibleGateway,
    private readonly prepareServingModel?: PrepareServingModel,
    private readonly toolMiddlewares: ToolMiddleware[] = [],
    private readonly getSkillsContext?: () => string,
    /** The parent's conversation: context files read for a sub-agent count as its reads. */
    private readonly readStateSessionKey = ""
  ) {}

  /**
   * Set by the orchestrator per spawn batch: evidence, usage and trace
   * accounting for the runs it starts (captured per run in `startRun`).
   */
  runObserver: SubAgentRunObserver | undefined;

  /**
   * The parent's user hooks (code mode): PreToolUse runs before each
   * sub-agent call's guards, SubagentStop when a run settles. Set by bootstrap.
   */
  hookRunner: Pick<ProjectHookRunner, "preToolUse" | "discard" | "run"> | undefined;

  /** `call_mcp_tool` → inner MCP call, as in the parent loop. Set by bootstrap. */
  resolveCapabilityCall: ResolveCapabilityCall | undefined;

  /**
   * Checkpoint hooks for merging a writing sub-agent's worktree back into the
   * parent. Unset (tests, no checkpoint plane): sub-agents share the workspace.
   */
  worktreeMerge: SubAgentMergeTarget | undefined;

  /** Set by bootstrap when the chat has a model catalog: a spawn may then run on another model. */
  modelServing: SubAgentModelServing | undefined;

  /** The window the server loaded for a model of the chat's connection. Set by bootstrap. */
  getServedContextTokens: SpawnSessionHost["getServedContextTokens"];

  /** Named agents (`.mokun/agents`, imported `.claude/agents`) — read once per conversation. */
  definitions: readonly SubAgentDefinition[] = [];

  /** Update the tool list used for newly spawned sub-agents. */
  updateSubAgentTools(tools: ToolDescriptor[]): void {
    this.subAgentTools = tools;
  }

  async handleSpawnSubAgent(
    toolCall: ProviderToolCall,
    context: SubAgentCallContext = {}
  ): Promise<SubAgentCallResult> {
    const args = parseSpawnSubAgentArgs(toolCall.function.arguments);
    if (!args) {
      return plain(
        "[error] Invalid spawn_subagent arguments: provide valid JSON with a 'prompt' that briefs the sub-agent."
      );
    }
    if (!this.subAgentTools) {
      return plain(
        "[error] SubAgentHandler not properly initialized: subAgentTools is missing. Cannot spawn sub-agent."
      );
    }
    const serving = resolveSpawnServing(this.modelServing, this.definitions, args, context);
    if ("error" in serving) return plain(serving.error);
    const contextFiles = await readSubAgentContextFiles({
      workspaceRoot: this.workspaceRoot,
      ctxFiles: args.ctxFiles,
      maxPromptTokens: this.getMaxPromptTokens?.(),
      readStateSessionKey: this.readStateSessionKey
    });
    const session = createSpawnSession(this.spawnHost(), args, context, contextFiles, serving.pick);
    const entry: SubAgentEntry = {
      session,
      ...(serving.pick ? { pick: serving.pick } : {}),
      background: args.background,
      running: null,
      abort: null,
      lastResult: null,
      resultSeen: false
    };
    rememberEntry(this.entries, session.state.id, entry);
    return this.startRun(entry, { label: spawnGoalLabel(args), brief: args.prompt }, false, {
      ...context,
      toolCallId: toolCall.id
    });
  }

  /** The gateway a run of this entry serves on: its own pick's, else the role's. */
  private gatewayOf(entry: SubAgentEntry): ProviderGateway | OpenAICompatibleGateway {
    return entry.pick && this.modelServing
      ? this.modelServing.gatewayForProvider(entry.pick.provider)
      : this.roleGateway();
  }

  async handleSubAgentTask(
    toolCall: ProviderToolCall,
    context: SubAgentCallContext = {}
  ): Promise<SubAgentCallResult> {
    const args = parseSubAgentTaskArgs(toolCall.function.arguments);
    if ("error" in args) return plain(`[error] ${args.error}`);
    if (args.action === "list") return plain(formatRoster([...this.entries.values()]));

    if (args.action === "wait") {
      const targets = args.agentId
        ? [lookupEntry(this.entries, args.agentId)].filter(
            (entry): entry is SubAgentEntry => entry !== null
          )
        : [...this.entries.values()].filter((entry) => entry.running !== null || !entry.resultSeen);
      if (args.agentId && targets.length === 0) return plain(unknownAgentMessage(args.agentId));
      if (targets.length === 0) return plain("No sub-agent is running or has an unseen report.");
      return waitForFirstReports(targets);
    }

    const entry = lookupEntry(this.entries, args.agentId!);
    if (!entry) return plain(unknownAgentMessage(args.agentId!));
    const { name, id } = entry.session.state;

    if (args.action === "stop") {
      if (entry.running === null) return plain(`Sub-agent ${name} (${id}) is not running.`);
      entry.abort?.abort();
      await entry.running;
      return claimResult(entry);
    }

    // message: queue into a running agent, or resume a finished one.
    if (entry.running !== null) {
      entry.session.inbox.push(args.message!);
      return plain(
        `Message queued for sub-agent ${name} (${id}); it reads it at its next turn. ` +
          `Its report arrives as a notice when it finishes, or call subagent_task with action="wait".`
      );
    }
    // A finished report the main agent has not seen yet (a background run
    // that settled while it was writing this message) rides along with the
    // resumed run's report instead of being overwritten.
    const unseen = !entry.resultSeen && entry.lastResult ? claimResult(entry) : undefined;
    appendParentMessage(entry.session, args.message!);
    entry.background = args.background ?? entry.background;
    return this.startRun(
      entry,
      { label: args.message!, brief: args.message! },
      true,
      { ...context, toolCallId: toolCall.id },
      unseen
    );
  }

  /** Background agents still running, or finished with a report the parent has not seen. */
  pendingBackground(): Array<{ id: string; name: string; status: string }> {
    return pendingBackgroundEntries(this.entries);
  }

  /** Finished background runs the parent has not seen; marks them seen. */
  takeBackgroundReports(): SubAgentBackgroundReport[] {
    return takeBackgroundReports(this.entries);
  }

  /** What a new session takes from this orchestrator, read at the spawn. */
  private spawnHost(): SpawnSessionHost {
    return {
      orchestratorId: this.orchestratorId,
      workspaceRoot: this.workspaceRoot,
      parentTools: this.subAgentTools!,
      toolMiddlewares: this.toolMiddlewares,
      definitions: this.definitions,
      hookRunner: this.hookRunner,
      resolveCapabilityCall: this.resolveCapabilityCall,
      modelServing: this.modelServing,
      roleGateway: this.roleGateway(),
      modelForRole: this.modelForRole,
      prepareServingModel: this.prepareServingModel,
      maxPromptTokens: this.getMaxPromptTokens?.(),
      getServedContextTokens: this.getServedContextTokens,
      skillsContext: this.getSkillsContext?.()
    };
  }

  /** What a run reads from this orchestrator, read when it starts. */
  private runHost(entry: SubAgentEntry): SubAgentRunHost {
    return {
      lanes: this.runLanes,
      gateway: this.gatewayOf(entry),
      workspaceRoot: this.workspaceRoot,
      sessionKey: this.readStateSessionKey,
      hookRunner: this.hookRunner,
      worktreeMerge: this.worktreeMerge
    };
  }

  /** Cancel every running sub-agent (submit ended or the session was reset). */
  stopAll(): void {
    for (const entry of this.entries.values()) entry.abort?.abort();
  }

  private startRun(
    entry: SubAgentEntry,
    goal: { label: string; brief: string },
    resumed: boolean,
    context: SubAgentCallContext,
    carried?: SubAgentCallResult
  ): Promise<SubAgentCallResult> {
    const { state } = entry.session;
    const parentSignal = context.abortSignal;
    const abort = new AbortController();
    const onParentAbort = (): void => abort.abort();
    parentSignal?.addEventListener("abort", onParentAbort, { once: true });
    if (parentSignal?.aborted) abort.abort();
    entry.abort = abort;
    const closeUserStop = allowUserStop(state.id, abort);
    entry.runSignal = parentSignal;
    entry.resultSeen = false;
    const observer = this.runObserver;
    refreshRunConfig(entry.session, context, abort.signal, this.gatewayOf(entry), observer);
    const events = { orchestratorId: this.orchestratorId, emitter: this.eventEmitter };
    announceRun(events, entry, goal, resumed, context, observer);
    const onProgress = forwardProgress(events, entry, observer);
    const noteOutsideText = watchOutsideText(entry);
    const run = (async (): Promise<SubAgentCallResult> => {
      const executed = await executeSubAgentRun(
        this.runHost(entry),
        entry,
        abort.signal,
        onProgress,
        () => {
          closeUserStop();
          parentSignal?.removeEventListener("abort", onParentAbort);
        }
      );
      noteOutsideText();
      return settleRun(events, entry, executed, carried, observer);
    })();
    entry.running = run;

    if (!entry.background) {
      return run.then(() => claimResult(entry));
    }
    return Promise.resolve(
      plain(
        `[sub-agent ${state.name} started in background] id: ${state.id}, type: ${requestedAgentType(entry.session)}${servedOnText(entry.pick)}. ` +
          `Keep working; its report arrives as a notice when it finishes. ` +
          `Use subagent_task with action="message" to steer it or action="wait" when you need its result.`
      )
    );
  }

  private roleGateway(): ProviderGateway | OpenAICompatibleGateway {
    return this.gatewayForRole?.("subagent") ?? this.gateway;
  }
}

function spawnGoalLabel(args: SpawnSubAgentArgs): string {
  return args.description || args.prompt;
}
