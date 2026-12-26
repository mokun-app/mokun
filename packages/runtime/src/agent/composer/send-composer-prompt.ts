/**
 * Memory-gate + system-prompt block extracted from AgentController.sendComposer:
 * primes memory injection, resolves chat thinking mode / language, and builds the shared
 * (cached) system prompt plus volatile request-tail reminders. Mode-specific
 * operating instructions are returned separately for history injection (2-06).
 */

import { folderAmbientInput } from "../context-epoch/ambient-inputs.js";
import { editedEmailDrafts } from "../context-epoch/sources/email-drafts.js";
import { FOLDER_LADDER_TOOLS } from "../context-epoch/sources/folder.js";
import { buildMemoryRetrievalQuery } from "../../memory/memory-context-injector.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { ChatThinkingMode } from "../theme.js";
import { DEFAULT_AGENT_MAX_TURNS } from "../theme.js";
import { resolveEffectiveThinkingLevel, resolveTurnThinkingMode } from "../thinking-mode-config.js";
import { buildSystemPrompt, buildToolContextReminder } from "../prompts/system-prompts.js";
import { shouldInjectMemoryForQuery } from "../turn-policy.js";
import { loadProjectInstructions } from "../../tools/project-instructions.js";
import { loadSurfaceDesignSystem } from "../../design/project-design-system.js";
import { resolvePrimedServingProfile } from "../../models/serving-profile-priming.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import { CHAT_SURFACE_SENTINEL } from "../prepare-tools.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { composeSystemPromptCacheKey } from "./send-composer-live-prompt.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface TurnPromptInput {
  currentState: AgentState;
  modelText: string;
  routerTools: ToolDescriptor[];
}

export interface TurnThinkingLevels {
  chatThinkingMode: ChatThinkingMode;
  /** The level asked for before the model clamped it (`resolveTurnThinkingMode`). */
  requestedThinkingMode: ChatThinkingMode;
  reasoningDisableEffort: "none" | "minimal" | undefined;
}

export interface TurnPromptResult {
  isChatSurface: boolean;
  thinking: TurnThinkingLevels;
  systemPrompt: string;
  toolContextReminder: string | undefined;
  maxTurns: number;
  promptChanged: boolean;
}

function folderFactsUnavailable(error: unknown): null {
  console.warn(`[send-composer] folder facts unavailable: ${unknownErrorMessage(error)}`);
  return null;
}

/**
 * The turn's thinking levels: exactly the user's setting (or the session's own
 * level) for the whole session — no per-message demotion, so the request and
 * the rendered template stay what was selected — clamped onto the model, the
 * level asked for before that clamp, and on no-think turns the provider's
 * confirmed disable value, so reasoning is skipped at the source and not just
 * via the prefill workaround.
 */
function submitThinkingLevels(
  host: SendComposerHost,
  state: AgentState,
  discovered: ReturnType<NonNullable<SendComposerHost["deps"]["getReasoningCapability"]>>
): TurnThinkingLevels {
  const model = {
    modelId: state.activeModel,
    provider: state.activeProvider || host.deps.getSettingsProvider?.()
  };
  const requestedThinkingMode = resolveTurnThinkingMode(
    state,
    host.deps.getChatThinkingMode?.(model) ?? "auto"
  );
  const chatThinkingMode = resolveEffectiveThinkingLevel(state, requestedThinkingMode, {
    ...model,
    discovered
  });
  const noThink =
    chatThinkingMode === "fast" || chatThinkingMode === "off" || chatThinkingMode === "none";
  return {
    chatThinkingMode,
    requestedThinkingMode,
    reasoningDisableEffort: noThink && discovered?.canDisable ? discovered.disableEffort : undefined
  };
}

/**
 * Memory is gated ONLY by the query policy (trivial/greeting turns). One atomic
 * prepare binds query, language, and gated state so commit cannot retrieve a
 * weaker snapshot.
 */
async function primeMemoryForSubmit(
  host: SendComposerHost,
  state: AgentState,
  modelText: string
): Promise<void> {
  const recentUserTexts = host.store
    .getState()
    .messages.filter((message) => message.role === "user")
    .slice(-3, -1)
    .map((message) => message.text ?? "");
  await host.deps.memoryInjector?.prepareSubmit({
    query: buildMemoryRetrievalQuery(modelText, recentUserTexts),
    gated: !shouldInjectMemoryForQuery(modelText),
    submitKey: `${state.sessionId}:${host.store.getState().messages.length}`
  });
}

/** The edit format and steering the active model's serving profile prefers. */
async function resolveSubmitServing(host: SendComposerHost, state: AgentState) {
  const providerEndpoint = host.deps.gateway.getEndpointUrl?.() ?? host.deps.getProviderBaseUrl?.();
  const providerIdentity =
    host.deps.gateway.getProviderIdentity?.() ?? host.deps.getSettingsProvider?.();
  const servingIdentity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(providerEndpoint, state.activeModel),
    {
      ...(providerIdentity ? { provider: providerIdentity } : {}),
      ...(providerEndpoint ? { endpointUrl: providerEndpoint } : {})
    }
  );
  const modelProfile = await resolvePrimedServingProfile(state.activeModel, servingIdentity);
  return { preferredEditFormat: modelProfile.preferredEditFormat, steering: modelProfile.steering };
}

/** Feed the Context Epoch loaders, then make sure the baseline env/instructions are ready. */
async function feedContextEpoch(
  host: SendComposerHost,
  surface: { workspaceSummary: string; isChatSurface: boolean },
  projectInstructions: ReturnType<typeof loadProjectInstructions>,
  routerTools: ToolDescriptor[]
): Promise<void> {
  const { workspaceSummary, isChatSurface } = surface;
  host.getContextEpochAmbientInputs().set({
    env: {
      workspaceSummary,
      cwd: host.deps.workspaceRoot,
      surface: isChatSurface ? "chat" : "code"
    },
    instructions: projectInstructions.content.trim()
      ? { version: projectInstructions.version, content: projectInstructions.content }
      : null,
    personalization: host.deps.getPersonalization?.() ?? null,
    skillCatalog: host.deps.skillService?.listCatalogEntries?.() ?? null,
    // DESIGN.md of a chat project or of a code workspace → append-only history notice.
    designSystem: loadSurfaceDesignSystem(host.deps.workspaceRoot, isChatSurface),
    // The chat's own folder → a notice of its own, never msg0.
    chatFolder: host.deps.getChatFolder?.() ?? null,
    // E-mail cards the user edited → a notice with their current text.
    emailDrafts: editedEmailDrafts(host.store.getState().messages),
    // Chat working folder → append-only history notice (never msg0).
    ...(isChatSurface && host.deps.getFolderFacts
      ? {
          folder: folderAmbientInput(
            await host.deps.getFolderFacts().catch(folderFactsUnavailable),
            routerTools.map((tool) => tool.name),
            FOLDER_LADDER_TOOLS
          )
        }
      : {})
  });
  await host.getContextEpochController().ensureInitialized();
}

/**
 * The cached system prompt, rebuilt only when its prefix identity key changed.
 * The key is surface + stable constitution inputs + the epoch whose baseline
 * msg0 carries. lean/trivial, chatThinkingMode and pinned groups stay out (they
 * ride in history reminders / tool plans / kwargs); workspace summary and
 * project instructions are Context Epoch sources (admit as notices).
 *
 * The loaded tool set is deliberately NOT part of the key: the volatile tool
 * inventory lives in the request-tail tool-context reminder, and keying on
 * tools would rebuild an identical prefix on every lazy-load. Todos are left
 * out for the same reason. Loaded skills are not keyed: their bodies are
 * conversation content, so a load never rebuilds this prompt.
 */
function resolveCachedSystemPrompt(
  host: SendComposerHost,
  inputs: {
    workspaceSummary: string;
    isChatSurface: boolean;
    cavemanLevel: ReturnType<NonNullable<SendComposerHost["deps"]["getCavemanLevel"]>>;
    preferredEditFormat: Awaited<ReturnType<typeof resolveSubmitServing>>["preferredEditFormat"];
  }
): { systemPrompt: string; promptChanged: boolean } {
  const epoch = host.getContextEpochController();
  const ambientReady = epoch.isInitialized() && Boolean(epoch.getAmbientBaselineSections().trim());
  const promptCacheKey = composeSystemPromptCacheKey({
    epochId: epoch.getEpochId(),
    isChatSurface: inputs.isChatSurface,
    cavemanLevel: inputs.cavemanLevel,
    preferredEditFormat: inputs.preferredEditFormat
  });
  const promptCache = host.getPromptCache();
  if (promptCache?.key === promptCacheKey) {
    return { systemPrompt: promptCache.prompt, promptChanged: false };
  }
  let systemPrompt = buildSystemPrompt({
    workspaceSummary: inputs.workspaceSummary,
    cavemanLevel: inputs.cavemanLevel,
    mcpServerCatalog: host.getToolDiagnostics().mcpServerCatalog,
    preferredEditFormat: inputs.preferredEditFormat,
    omitWorkspaceSuffix: ambientReady
    // projectInstructions omitted — Context Epoch owns them
  });
  if (ambientReady) {
    systemPrompt = `${systemPrompt}\n\n${epoch.getAmbientBaselineSections().trim()}`;
  }
  host.setPromptCache({ key: promptCacheKey, prompt: systemPrompt });
  return { systemPrompt, promptChanged: true };
}

export async function buildTurnPromptContext(
  host: SendComposerHost,
  input: TurnPromptInput
): Promise<TurnPromptResult> {
  const { currentState, modelText, routerTools } = input;

  // Always read the latest workspace summary via the getter.
  const workspaceSummary = host.deps.getWorkspaceSummary();
  const isChatSurface = workspaceSummary.includes(CHAT_SURFACE_SENTINEL);

  const cavemanLevel = host.deps.getCavemanLevel?.() ?? "off";
  // User-authored AGENTS.md / CLAUDE.md / other harness instruction files — mtime-cached, so
  // this is cheap; the version string keys the prompt cache.
  const projectInstructions = loadProjectInstructions(host.deps.workspaceRoot);
  await host.deps.prepareServingModel?.("main", currentState.activeModel);
  const reasoningCapability = host.deps.getReasoningCapability?.(currentState.activeModel);
  const thinking = submitThinkingLevels(host, currentState, reasoningCapability);
  // Reply language is the system prompt's "latest message wins" + the model,
  // in every language — no harness language detection, no language whip.
  await primeMemoryForSubmit(host, currentState, modelText);
  const { preferredEditFormat, steering } = await resolveSubmitServing(host, currentState);
  await feedContextEpoch(
    host,
    { workspaceSummary, isChatSurface },
    projectInstructions,
    routerTools
  );

  const { systemPrompt, promptChanged } = resolveCachedSystemPrompt(host, {
    workspaceSummary,
    isChatSurface,
    cavemanLevel,
    preferredEditFormat
  });

  // Volatile request-tail reminder (tool inventory).
  const toolContextReminder = buildToolContextReminder({
    availableToolNames: routerTools.map((t) => t.name),
    mcpServerCatalog: host.getToolDiagnostics().mcpServerCatalog,
    mcpUnavailableServerNames: host.resolveMcpUnavailableServers(),
    workspaceRoot: host.deps.workspaceRoot,
    steering
  });

  const maxTurns = host.deps.getMaxTurns?.() ?? DEFAULT_AGENT_MAX_TURNS;

  return {
    isChatSurface,
    thinking,
    systemPrompt,
    toolContextReminder,
    maxTurns,
    promptChanged
  };
}
