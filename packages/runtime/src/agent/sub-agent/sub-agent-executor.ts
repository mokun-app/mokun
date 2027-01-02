import { cancelMarker } from "./sub-agent-user-stop.js";
import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import {
  resolveServingModelRuntimeProfile,
  shouldEnableThinkingForModel
} from "../../models/model-runtime-profile.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import { toolTransportEnforcesDeclaredOrder } from "../turn/tool-call/tool-transport-order.js";
import { buildStructuredToolModeInstruction } from "../turn/tool-call/structured-tool-mode.js";
import type {
  SubAgentConfig,
  SubAgentRunResult,
  SubAgentState,
  SubAgentStop,
  SubAgentEventHandler,
  ToolDescriptor
} from "./types.js";
import { countTokens } from "../../utils/tokenizer.js";
import { resolveDefaultCompactionThreshold } from "../turn/history/prompt-compaction-policy.js";
import { resolveDesiredTurnMaxTokens } from "../turn/provider-limits/provider-payload-policy.js";

import { getStaticSubAgentPrompt, getDynamicSubAgentContext } from "./prompts.js";
import { generateSubAgentName } from "../presentation/name-generator.js";
import { buildSubAgentInitialMessage } from "./sub-agent-prompt-builder.js";
import { prepareSubAgentTools } from "./sub-agent-tool-prep.js";
import { formatParentMessage } from "./sub-agent-executor-helpers.js";
import {
  driveSubAgentTurns,
  type SubAgentRunProgress,
  type SubAgentRunSetup
} from "./sub-agent-executor-turns.js";
import { resolveSubAgentExploreBudget } from "./sub-agent-explore-budget.js";
import { toError } from "../../utils/unknown-error.js";

export { formatParentMessage };

/**
 * Create a new sub-agent from configuration.
 */
export function createSubAgent(config: SubAgentConfig): {
  state: SubAgentState;
  staticPrompt: string;
  dynamicContext: string;
  initialMessage: string;
  toolDefinitions: ProviderToolDefinition[];
  executableTools: Map<string, ToolDescriptor>;
} {
  // The display name is unique per process (`generateSubAgentName`), so it is
  // the id too: every label, roster line and `agent_id` reads "Glyph".
  const name = config.name ?? generateSubAgentName();
  const id = name;

  const dynamicContext = getDynamicSubAgentContext(
    config.cwd ?? process.cwd(),
    config.skillsContext
  );

  // Structured task spec for the sub-agent, optimized for small models:
  // clear sections, no ambiguity. See sub-agent-prompt-builder.ts.
  const initialMessage = buildSubAgentInitialMessage(config);

  // Rerank parentTools against the sub-agent's specific goal, pin
  // workspace/shell/CodeGraph/browser-QA primitives, and build the provider
  // tool definitions + executable-tool lookup. See sub-agent-tool-prep.ts.
  const { toolDefinitions, executableTools } = prepareSubAgentTools(config);

  const staticPrompt = getStaticSubAgentPrompt(
    config.agentType,
    config.maxTurns ?? SUB_AGENT_DEFAULT_MAX_TURNS,
    new Set(toolDefinitions.map((tool) => tool.function.name))
  );

  const state: SubAgentState = {
    id,
    name,
    type: config.agentType,
    goal: config.goal,
    status: "pending"
  };

  return { state, staticPrompt, dynamicContext, initialMessage, toolDefinitions, executableTools };
}

/**
 * Turn budget of ONE run (a spawn or a resume). Autonomous sub-agents explore,
 * edit and verify on their own; livelock protection is the run's recovery
 * budgets, not a tight turn cap.
 * @provenance cap
 */
export const SUB_AGENT_DEFAULT_MAX_TURNS = 50;

/**
 * A sub-agent conversation that outlives one run: the main agent can message a
 * finished agent (resume with its context intact) or queue a message into a
 * running one (delivered at its next turn boundary).
 */
export interface SubAgentSession {
  readonly state: SubAgentState;
  readonly config: SubAgentConfig;
  messages: ProviderMessage[];
  readonly toolDefinitions: ProviderToolDefinition[];
  readonly executableTools: Map<string, ToolDescriptor>;
  /** Parent messages waiting for the next turn boundary of a running agent. */
  readonly inbox: string[];
  readonly filesModified: Map<string, string>;
  readonly appendFingerprints: Map<string, Set<string>>;
  /** Write targets of previewed calls: named in reports, never on disk. */
  readonly previewedPaths: Set<string>;
}

/** Create a session with its system prompt, context and task brief. */
export function createSubAgentSession(config: SubAgentConfig): SubAgentSession {
  const { state, staticPrompt, dynamicContext, initialMessage, toolDefinitions, executableTools } =
    createSubAgent(config);
  return {
    state,
    config,
    messages: [
      { role: "system", content: staticPrompt },
      { role: "system", content: dynamicContext },
      { role: "user", content: initialMessage }
    ],
    toolDefinitions,
    executableTools,
    inbox: [],
    filesModified: new Map(),
    appendFingerprints: new Map(),
    previewedPaths: new Set()
  };
}

/**
 * Resume a finished session: the message becomes the next user turn. Call
 * {@link runSubAgentSession} afterwards.
 */
export function appendParentMessage(session: SubAgentSession, message: string): void {
  session.messages.push({ role: "user", content: formatParentMessage(message) });
  session.state.status = "pending";
}

/**
 * Run the session until the sub-agent answers without a tool call (natural
 * completion), the abort signal fires, or this run's turn budget is spent.
 * Messages queued in `session.inbox` enter at turn boundaries.
 */
export async function runSubAgentSession(
  session: SubAgentSession,
  onEvent?: SubAgentEventHandler
): Promise<SubAgentRunResult> {
  // Paths THIS run wrote, including rewrites of files an earlier run of the
  // session wrote — a resume that fixes its own file must re-arm verification.
  const writtenThisRun = new Set<string>();
  const resumedSession =
    session.filesModified.size > 0 || session.messages.some((m) => m.role === "tool");

  session.state.status = "running";
  // Declared outside try so the catch block can report diagnostic info when a
  // stream failure occurs mid-execution.
  const progress: SubAgentRunProgress = {
    output: "",
    finalMessage: "",
    turnCount: 0,
    completedNaturally: false
  };

  try {
    const setup = await prepareSubAgentRun(session);
    await driveSubAgentTurns(session, setup, progress, writtenThisRun, resumedSession, onEvent);
    return finishSubAgentRun(session, setup, progress, [...writtenThisRun]);
  } catch (error) {
    return failedSubAgentRun(error, session, progress, [...writtenThisRun]);
  }
}

/** How the run thinks: what the parent asked for, as far as the model can. */
function thinkingOfRun(
  config: SubAgentSession["config"],
  modelProfile: SubAgentRunSetup["modelProfile"]
): Pick<SubAgentRunSetup, "enableThinking" | "reasoningEffort"> {
  const thinking = config.parentBrief?.thinking;
  const enableThinking = shouldEnableThinkingForModel(
    modelProfile,
    thinking?.enable_thinking ?? true
  );
  // A model that cannot think gets no level; "none" goes only with thinking off.
  const reasoningEffort =
    (thinking?.reasoning_effort === "none") === !enableThinking
      ? thinking?.reasoning_effort
      : undefined;
  return { enableThinking, reasoningEffort };
}

/** Selects the model once per run; the session keeps its conversation, not its model, so a settings change applies to the next resume. */
async function prepareSubAgentRun(session: SubAgentSession): Promise<SubAgentRunSetup> {
  const { config, toolDefinitions } = session;
  const modelSelection = await config.modelForRole("subagent");
  const selectedModel = modelSelection.modelId;
  await config.prepareServingModel?.("subagent", selectedModel);
  const endpointUrl = config.gateway.getEndpointUrl?.();
  const provider = config.gateway.getProviderIdentity?.();
  const servingIdentity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(endpointUrl, selectedModel),
    {
      ...(provider ? { provider } : {}),
      ...(endpointUrl ? { endpointUrl } : {})
    }
  );
  const modelProfile = resolveServingModelRuntimeProfile(selectedModel, servingIdentity);

  const { enableThinking, reasoningEffort } = thinkingOfRun(config, modelProfile);

  const requestTools = toolDefinitions.length > 0 ? toolDefinitions : undefined;
  const useStructuredToolMode = Boolean(
    requestTools?.length &&
    modelProfile.preferStructuredToolCalls &&
    modelProfile.supportsStructuredOutput
  );
  if (useStructuredToolMode && requestTools) {
    const instruction = buildStructuredToolModeInstruction(requestTools, "proactive", "catalog");
    if (!session.messages.some((m) => m.role === "system" && m.content === instruction)) {
      session.messages.push({ role: "system", content: instruction });
    }
  }
  const toolSpecTokens = requestTools ? countTokens(JSON.stringify(requestTools)) : 0;

  const maxTurns = config.maxTurns ?? SUB_AGENT_DEFAULT_MAX_TURNS;
  const MAX_OUTPUT = 50_000;

  // Keep sub-agent requests under the parent/user budget too. Tool schemas
  // count here because local providers reject the whole request, not just
  // the chat-message portion, when the payload is oversized.
  const compactTokens = resolveDefaultCompactionThreshold(config.maxPromptTokens);

  const servingClass = config.parentBrief?.harness.servingClass ?? "local_fragile";
  const maxExploreTurns = resolveSubAgentExploreBudget(servingClass);

  return {
    selectedModel,
    modelProfile,
    airlockProfile: {
      resultRendering: modelProfile.resultRendering,
      normalization: modelProfile.normalization,
      orderEnforcingGrammar: toolTransportEnforcesDeclaredOrder({
        dialect: {
          dialectModelId: selectedModel,
          inbandDialectActive: undefined,
          structuredToolFallbackActive: useStructuredToolMode
        },
        toolSurface: { servingIdentity }
      })
    },
    enableThinking,
    reasoningEffort,
    requestTools,
    useStructuredToolMode,
    toolSpecTokens,
    maxTurns,
    maxOutput: MAX_OUTPUT,
    desiredMaxTokens: resolveDesiredTurnMaxTokens({
      modelProfile,
      offersTools: requestTools !== undefined,
      thinking: enableThinking,
      serving: { provider, endpointUrl }
    }),
    compactTokens,
    servingClass,
    maxExploreTurns
  };
}

function finishSubAgentRun(
  session: SubAgentSession,
  setup: SubAgentRunSetup,
  progress: SubAgentRunProgress,
  filesWritten: string[]
): SubAgentRunResult {
  const { config, state } = session;
  const { completedNaturally } = progress;
  // Parent abort after a natural final answer is not incompleteness — the child
  // already finished (Anvil class: parent mid-stream retry while spawn returns).
  let { stoppedBy, stopMarker } = progress;
  const stop = (reason: SubAgentStop, marker: string): void => {
    progress.output += `\n${marker}`;
    stoppedBy ??= reason;
    stopMarker ??= marker;
  };
  if (config.abortSignal?.aborted && !completedNaturally) {
    stop("cancelled", cancelMarker(config.abortSignal));
  } else if (!completedNaturally && progress.turnCount >= setup.maxTurns) {
    stop("turnLimit", `[Reached maximum turn limit (${setup.maxTurns}) — task may be incomplete]`);
  }

  const trimmedOutput = progress.output.trim();
  const finalOutput =
    trimmedOutput.length > setup.maxOutput
      ? trimmedOutput.slice(0, setup.maxOutput) + "\n…[result text capped for parent]"
      : trimmedOutput;

  state.status = "completed";

  return {
    output: finalOutput,
    finalMessage: progress.finalMessage,
    completedNaturally,
    ...(stoppedBy ? { stoppedBy } : {}),
    ...(stopMarker ? { stopMarker } : {}),
    filesWritten
  };
}

function failedSubAgentRun(
  error: unknown,
  session: SubAgentSession,
  progress: SubAgentRunProgress,
  filesWritten: string[]
): SubAgentRunResult {
  const { config, state } = session;
  // A stop (main agent or user cancel) aborts the stream mid-request: the
  // run is interrupted, not failed, and the session stays resumable.
  if (config.abortSignal?.aborted) {
    state.status = "completed";
    const stopMarker = cancelMarker(config.abortSignal);
    const cancelledOutput = `${progress.output.trim()}\n${stopMarker}`.trim();
    return {
      output: cancelledOutput,
      finalMessage: "",
      completedNaturally: false,
      stoppedBy: progress.stoppedBy ?? "cancelled",
      stopMarker,
      filesWritten
    };
  }
  state.status = "error";
  const err = toError(error);

  let errorMessage = err.message;
  if (err.name === "ProviderNetworkError") {
    errorMessage =
      `Stream connection lost during sub-agent execution (${state.name}). ` +
      `The provider may have dropped the connection — this can happen with large outputs ` +
      `when the local LLM server runs out of memory or the network stalls. ` +
      `Accumulated output before failure: ${progress.output.length} chars, ${progress.turnCount} turns completed.`;
  }

  return {
    output: `<error>\nSubagent ${state.name} failed: ${errorMessage}\n</error>`,
    finalMessage: "",
    completedNaturally: false,
    stoppedBy: "error",
    filesWritten
  };
}
