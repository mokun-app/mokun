import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  appendParentMessage,
  createSubAgentSession,
  runSubAgentSession,
  type SubAgentSession
} from "../sub-agent/sub-agent-executor.js";
import { generateSubAgentName } from "../presentation/name-generator.js";
import type {
  ModelSelectionResult,
  SubAgentEventHandler,
  SubAgentRunObserver,
  SubAgentRunResult,
  ToolDescriptor
} from "../sub-agent/types.js";
import type { AgentEventEmitter } from "../events.js";
import type { OpenAICompatibleGateway } from "../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../models/provider-types.js";
import { endpointDecodeWidth, servingEndpointKey } from "../../provider/serving-slots.js";
import type { ModelRole, PrepareServingModel } from "../../models/types.js";
import { readSubAgentContextFiles } from "../sub-agent/sub-agent-context-files.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import type { ProjectHookRunner } from "../../hooks/project-hooks.js";
import { driveSubAgentRun, SubAgentRunFailure } from "./sub-agent-run-drive.js";
import type { SubAgentMergeTarget } from "../sub-agent/sub-agent-worktree.js";
import { findSubAgentDefinition, type SubAgentDefinition } from "../sub-agent/agent-definitions.js";
import {
  parseSpawnSubAgentArgs,
  parseSubAgentTaskArgs,
  type SpawnSubAgentArgs
} from "../../skills/sub-agent-tool-args.js";
import type { ResolveCapabilityCall } from "./capability-call-admission.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  formatRoster,
  plain,
  servedOnText,
  unknownAgentMessage,
  type SubAgentBackgroundReport,
  type SubAgentCallContext,
  type SubAgentCallResult
} from "./sub-agent-run-report.js";
import {
  resolveSubAgentModelPick,
  type SubAgentModelPick,
  type SubAgentModelServing
} from "../sub-agent/sub-agent-model-pick.js";
import { RunSlots } from "./sub-agent-run-slots.js";
import {
  announceRun,
  forwardProgress,
  refreshRunConfig,
  settleRun,
  type SubAgentEntry
} from "./sub-agent-run-lifecycle.js";

export { parseSpawnSubAgentArgs } from "../../skills/sub-agent-tool-args.js";

const MAX_KEPT_SESSIONS = 16; // @provenance cap

/**
 * Sub-agent runs a hosted endpoint is sent at once; a local server is lowered
 * to the slots it reports (`endpointDecodeWidth`).
 * @provenance design
 */
export const HOSTED_SUB_AGENT_WIDTH = 4;

/**
 * Owns every sub-agent of one orchestrator: spawn, resume by message, queued
 * messages into running agents, background runs and their unseen reports, and
 * the per-endpoint concurrency limit shared by foreground and background runs.
 */
export class SubAgentHandler {
  private readonly entries = new Map<string, SubAgentEntry>();
  /** One lane per serving endpoint (`""` when the gateway names none): runs on different servers never wait on each other. */
  private readonly runLanes = new Map<string, RunSlots>();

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
    const serving = this.resolveServing(args, context);
    if ("error" in serving) return plain(serving.error);
    const contextFiles = await readSubAgentContextFiles({
      workspaceRoot: this.workspaceRoot,
      ctxFiles: args.ctxFiles,
      maxPromptTokens: this.getMaxPromptTokens?.(),
      readStateSessionKey: this.readStateSessionKey
    });
    const session = this.createSpawnSession(args, context, contextFiles, serving.pick);
    const entry: SubAgentEntry = {
      session,
      ...(serving.pick ? { pick: serving.pick } : {}),
      background: args.background,
      running: null,
      abort: null,
      lastResult: null,
      resultSeen: false
    };
    this.remember(session.state.id, entry);
    return this.startRun(entry, { label: spawnGoalLabel(args), brief: args.prompt }, false, {
      ...context,
      toolCallId: toolCall.id
    });
  }

  /** The model rule for this spawn; `pick` is set only for a model other than the chat's. */
  private resolveServing(
    args: SpawnSubAgentArgs,
    context: SubAgentCallContext
  ): { pick?: SubAgentModelPick } | { error: string } {
    const serving = this.modelServing;
    if (!serving) return {};
    const main = serving.mainPick();
    const resolved = resolveSubAgentModelPick({
      requested: args.model,
      requestedProvider: args.provider,
      definitionModel: findSubAgentDefinition(this.definitions, args.agentName)?.model,
      main,
      catalog: serving.catalog,
      userTexts: context.userTexts ?? []
    });
    if ("error" in resolved) return resolved;
    const { provider, model } = resolved.pick;
    if (provider === main.provider && model === main.model) return {};
    return { pick: { ...resolved.pick, onChatProvider: provider === main.provider } };
  }

  /** The gateway a run of this entry serves on: its own pick's, else the role's. */
  private gatewayOf(entry: SubAgentEntry): ProviderGateway | OpenAICompatibleGateway {
    return entry.pick && this.modelServing
      ? this.modelServing.gatewayForProvider(entry.pick.provider)
      : this.roleGateway();
  }

  /** The config of a run on another model: its model, its provider's probe and its window's budget. */
  private pickServingConfig(pick: { provider: string; model: string }) {
    const promptTokens = this.modelServing?.maxPromptTokensFor(pick);
    const prepare = this.prepareServingModel;
    return {
      modelForRole: (role: ModelRole): Promise<ModelSelectionResult> =>
        Promise.resolve({ role, modelId: pick.model, source: "session" as const }),
      ...(prepare
        ? {
            prepareServingModel: ((role, modelId, options) =>
              prepare(role, modelId, {
                ...options,
                provider: pick.provider
              })) as PrepareServingModel
          }
        : {}),
      ...(promptTokens !== undefined ? { maxPromptTokens: promptTokens } : {})
    };
  }

  /** The session a spawn runs in, built from the brief, the named definition and the parent's facts. */
  private createSpawnSession(
    args: SpawnSubAgentArgs,
    context: SubAgentCallContext,
    contextFiles: Awaited<ReturnType<typeof readSubAgentContextFiles>>,
    pick: { provider: string; model: string } | undefined
  ): SubAgentSession {
    const definition = findSubAgentDefinition(this.definitions, args.agentName);
    return createSubAgentSession({
      parentId: this.orchestratorId,
      goal: args.prompt,
      contextFiles: contextFiles.embedded,
      ...(contextFiles.listed.length > 0 ? { listedContextFiles: contextFiles.listed } : {}),
      agentType: definition?.agentType ?? args.agentType,
      ...(definition
        ? {
            definition: {
              name: definition.name,
              prompt: definition.prompt,
              ...(definition.tools ? { tools: definition.tools } : {})
            }
          }
        : {}),
      parentTools: this.subAgentTools!,
      toolMiddlewares: this.toolMiddlewares,
      ...(this.hookRunner
        ? {
            preToolUseHook: (call: ProviderToolCall) => this.hookRunner!.preToolUse(call),
            releasePreToolUse: (id: string) => this.hookRunner!.discard(id)
          }
        : {}),
      ...(this.resolveCapabilityCall ? { resolveCapabilityCall: this.resolveCapabilityCall } : {}),
      gateway: pick ? this.modelServing!.gatewayForProvider(pick.provider) : this.roleGateway(),
      modelForRole: this.modelForRole,
      ...(this.prepareServingModel ? { prepareServingModel: this.prepareServingModel } : {}),
      cwd: this.workspaceRoot,
      name: generateSubAgentName(),
      parentHistorySummary: context.parentHistorySummary,
      ...(context.parentFilesModifiedThisSession
        ? { parentFilesModifiedThisSession: context.parentFilesModifiedThisSession }
        : {}),
      parentFilesModifiedAtSpawn: new Map(context.parentFilesModifiedThisSession ?? []),
      ...(context.parentFileWriteGenerations
        ? { parentFileWriteGenerations: context.parentFileWriteGenerations }
        : {}),
      parentFileWriteGenerationsAtSpawn: new Map(context.parentFileWriteGenerations ?? []),
      ...this.maxPromptTokensConfig(),
      ...(pick ? this.pickServingConfig(pick) : {}),
      ...(context.parentBrief ? { parentBrief: context.parentBrief } : {}),
      ...(this.getSkillsContext?.() ? { skillsContext: this.getSkillsContext() } : {})
    });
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
        ? [this.lookup(args.agentId)].filter((entry): entry is SubAgentEntry => entry !== null)
        : [...this.entries.values()].filter((entry) => entry.running !== null || !entry.resultSeen);
      if (args.agentId && targets.length === 0) return plain(unknownAgentMessage(args.agentId));
      if (targets.length === 0) return plain("No sub-agent is running or has an unseen report.");
      return this.waitForFirstReports(targets);
    }

    const entry = this.lookup(args.agentId!);
    if (!entry) return plain(unknownAgentMessage(args.agentId!));
    const { name, id } = entry.session.state;

    if (args.action === "stop") {
      if (entry.running === null) return plain(`Sub-agent ${name} (${id}) is not running.`);
      entry.abort?.abort();
      await entry.running;
      return this.claimResult(entry);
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
    const unseen = !entry.resultSeen && entry.lastResult ? this.claimResult(entry) : undefined;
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

  /**
   * `wait` returns as soon as ONE target finished, with every report that is
   * ready by then, and names the agents still running — the main agent reads
   * early reports while the slow one works, and waits again when it needs it.
   */
  private async waitForFirstReports(targets: SubAgentEntry[]): Promise<SubAgentCallResult> {
    const running = targets.filter((entry) => entry.running !== null);
    const anyReady = targets.some((entry) => entry.running === null);
    if (!anyReady && running.length > 0) {
      await Promise.race(running.flatMap((entry) => (entry.running ? [entry.running] : [])));
    }
    const ready = targets.filter((entry) => entry.running === null);
    const results = ready.map((entry) => this.claimResult(entry));
    const stillRunning = targets.filter((entry) => entry.running !== null);
    const pending =
      stillRunning.length > 0
        ? `Still running: ${stillRunning
            .map(({ session }) => `${session.state.name} (${session.state.id})`)
            .join(", ")} — call subagent_task with action="wait" again for their reports.`
        : "";
    const reports = results.filter((r) => r.isReport);
    const parts = [...results.map((r) => r.output), ...(pending ? [pending] : [])];
    if (reports.length === 0) return plain(parts.join("\n"));
    return {
      output: parts.join("\n\n---\n\n"),
      isReport: true,
      filesWritten: reports.flatMap((r) => r.filesWritten)
    };
  }

  /** Background agents still running, or finished with a report the parent has not seen. */
  pendingBackground(): Array<{ id: string; name: string; status: string }> {
    return [...this.entries.values()]
      .filter((entry) => entry.background && (entry.running !== null || !entry.resultSeen))
      .map((entry) => ({
        id: entry.session.state.id,
        name: entry.session.state.name,
        status: entry.running !== null ? "running" : "finished"
      }));
  }

  /** Finished background runs the parent has not seen; marks them seen. */
  takeBackgroundReports(): SubAgentBackgroundReport[] {
    const reports: SubAgentBackgroundReport[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.background || entry.running !== null || entry.resultSeen || !entry.lastResult)
        continue;
      entry.resultSeen = true;
      reports.push({
        agentId: entry.session.state.id,
        name: entry.session.state.name,
        report: entry.lastResult.output,
        filesWritten: entry.lastResult.filesWritten
      });
    }
    return reports;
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
    entry.runSignal = parentSignal;
    entry.resultSeen = false;
    const observer = this.runObserver;
    refreshRunConfig(entry.session, context, abort.signal, this.gatewayOf(entry), observer);
    const events = { orchestratorId: this.orchestratorId, emitter: this.eventEmitter };
    announceRun(events, entry, goal, resumed, context, observer);
    const onProgress = forwardProgress(events, entry, observer);
    const run = (async (): Promise<SubAgentCallResult> => {
      const executed = await this.executeRun(entry, abort.signal, onProgress, () =>
        parentSignal?.removeEventListener("abort", onParentAbort)
      );
      return settleRun(events, entry, executed, carried, observer);
    })();
    entry.running = run;

    if (!entry.background) {
      return run.then(() => this.claimResult(entry));
    }
    return Promise.resolve(
      plain(
        `[sub-agent ${state.name} started in background] id: ${state.id}, type: ${state.type}${servedOnText(entry.pick)}. ` +
          `Keep working; its report arrives as a notice when it finishes. ` +
          `Use subagent_task with action="message" to steer it or action="wait" when you need its result.`
      )
    );
  }

  /** Wait for a slot, drive the session to its result, release the slot. */
  private async executeRun(
    entry: SubAgentEntry,
    signal: AbortSignal,
    onProgress: SubAgentEventHandler,
    detachParentAbort: () => void
  ): Promise<{ result: SubAgentRunResult; written: Set<string> }> {
    const { state } = entry.session;
    const releaseSlot = await this.acquireRunSlot(entry, signal);
    try {
      if (!releaseSlot) {
        return {
          result: {
            output: "[sub-agent cancelled before it started]",
            finalMessage: "",
            completedNaturally: false,
            filesWritten: []
          },
          written: new Set<string>()
        };
      }
      return await driveSubAgentRun({
        session: entry.session,
        run: () => runSubAgentSession(entry.session, onProgress),
        worker: { id: state.id, name: state.name },
        abortSignal: signal,
        runSignal: entry.runSignal,
        workspaceRoot: this.workspaceRoot,
        sessionKey: this.readStateSessionKey,
        hookRunner: this.hookRunner,
        // A writing agent works in its own worktree; explore agents never write.
        worktreeMerge: state.type === "general" ? this.worktreeMerge : undefined
      });
    } catch (error) {
      // The session loop maps provider failures itself; this is the last
      // line so a background run can never reject unobserved.
      const msg = unknownErrorMessage(error);
      const merged = error instanceof SubAgentRunFailure ? error : undefined;
      const mergeNote = merged?.mergeNote ? `\n${merged.mergeNote}` : "";
      return {
        result: {
          output: `<error>\nSubagent ${state.name} failed: ${msg}\n</error>${mergeNote}`,
          finalMessage: "",
          completedNaturally: false,
          filesWritten: merged?.applied ?? []
        },
        written: new Set<string>(merged?.applied)
      };
    } finally {
      releaseSlot?.();
      detachParentAbort();
    }
  }

  /** The slot's release; null when the run was cancelled while it waited (no slot is held then). */
  private async acquireRunSlot(
    entry: SubAgentEntry,
    signal: AbortSignal
  ): Promise<(() => void) | null> {
    const gateway = this.gatewayOf(entry);
    const url = gateway.getEndpointUrl?.() ?? "";
    const key = url ? servingEndpointKey(url) : "";
    let lane = this.runLanes.get(key);
    if (!lane) {
      lane = new RunSlots();
      this.runLanes.set(key, lane);
    }
    const slots = lane;
    const limit = await endpointDecodeWidth(HOSTED_SUB_AGENT_WIDTH, gateway);
    const ahead = slots.runsAhead(limit);
    if (ahead > 0) entry.queuedBehind = ahead;
    else delete entry.queuedBehind;
    return (await slots.acquire(limit, signal)) ? () => slots.release() : null;
  }

  /** Hand `lastResult` over once; a second consumer gets a pointer, not a re-booking. */
  private claimResult(entry: SubAgentEntry): SubAgentCallResult {
    const { name, id } = entry.session.state;
    if (!entry.lastResult) return plain(`Sub-agent ${name} (${id}) has no report yet.`);
    if (entry.resultSeen) {
      return plain(`Sub-agent ${name} (${id}) already reported to you; see its earlier result.`);
    }
    entry.resultSeen = true;
    return entry.lastResult;
  }

  private lookup(idOrName: string): SubAgentEntry | null {
    const key = idOrName.trim();
    const direct = this.entries.get(key);
    if (direct) return direct;
    const lower = key.toLowerCase();
    for (const entry of this.entries.values()) {
      if (entry.session.state.name.toLowerCase() === lower) return entry;
    }
    return null;
  }

  /** Keep the newest sessions; drop the oldest idle one past the cap. */
  private remember(id: string, entry: SubAgentEntry): void {
    this.entries.set(id, entry);
    if (this.entries.size <= MAX_KEPT_SESSIONS) return;
    for (const [oldId, old] of this.entries) {
      if (old.running === null && old.resultSeen) {
        this.entries.delete(oldId);
        return;
      }
    }
  }

  private roleGateway(): ProviderGateway | OpenAICompatibleGateway {
    return this.gatewayForRole?.("subagent") ?? this.gateway;
  }

  private maxPromptTokensConfig(): { maxPromptTokens?: number } {
    const maxPromptTokens = this.getMaxPromptTokens?.();
    return maxPromptTokens !== undefined ? { maxPromptTokens } : {};
  }
}

function spawnGoalLabel(args: SpawnSubAgentArgs): string {
  return args.description || args.prompt;
}
