import type { SandboxWideningStore } from "../../../sandbox/types.js";
import type { DesignMediumEntryDeps } from "../../../design/design-medium-entry.js";
import { currentToolWorkspace, outsideWorktreeSink } from "../../tool-workspace-scope.js";
import { type WorkbenchToolDeps } from "./workbench-tool-handlers.js";
import type { MemoryOfferVerdict } from "./memory-tool-handlers.js";
import type { ProjectChatHistory } from "../../../sessions/project-chat-history.js";
import { incognitoRefusal } from "../../durable-effects.js";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { parseToolArgumentsStrict } from "../../../agent/dialect/tool-arg-normalize.js";
import { handleSynthesizeSkill, type InstallSynthesizedSkill } from "../../skill-synthesis.js";
import type { KnowledgeIndex } from "../../../project-knowledge/project-knowledge-index-types.js";
import type { ProjectKnowledgeSource } from "../../../project-knowledge/project-knowledge-types.js";
import { handleWebTool } from "./web-tool-handlers.js";
import { runDeepResearch } from "./deep-research-handler.js";
import { handleNavigateTool } from "./navigate-tool-handler.js";
import {
  createBuiltinCallScope,
  dispatchControlTools,
  dispatchWorkspaceReadTools
} from "./builtin-control-dispatch.js";
import {
  dispatchOfficeShellWriteTools,
  dispatchScanAndArtifactTools
} from "./builtin-deliverable-dispatch.js";
import {
  buildWebToolDeps,
  dispatchAnalysisTool,
  dispatchDeliverableEditTools,
  dispatchKnowledgeTools
} from "./builtin-research-dispatch.js";
import { type SandboxRootSource } from "../../sandbox-roots.js";
import { type SessionMessageToolDeps } from "./session-message-tool-handlers.js";
import { type McpCapabilityToolDeps } from "./mcp-capability-tool-handlers.js";
import type { ResearchSearchSource } from "../../research-search-source.js";
import { handleTodoToolCall } from "./todo-tool-handlers.js";
import { type AnalysisKernelDeps } from "./analysis-tool-handlers.js";
import type { MemoryService } from "../../../memory/memory-service.js";
import { notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { toolCallIsReadOnly } from "../../tool-effects.js";
import { invalidateDocumentFileListings } from "../../workspace/workspace-document-listing.js";
import type { CodeRepairSession } from "../../../diagnostics/code-repair-session.js";
import { type SearchCallOptions } from "../../web/web-search.js";
import type { ResearchPlanner } from "./web-digest.js";
import type { SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import { type ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import type { ImageAttachment } from "../../../image/types.js";
import { baselineGitControl } from "../../../workspace/host-git.js";
import { resolveEffectiveSessionToolName } from "../../session-actions.js";
import { finalizeShellGovernance, prepareShellGovernance } from "../../shell/shell-governance.js";
import { ToolWriteSession, type WritePlaneCheckpointSink } from "./tool-write-plane.js";
import {
  CheckpointRefusedError,
  formatCheckpointRefusal,
  type HandlerWriteContext
} from "./tool-write-context.js";

export type {
  UserInputOption,
  UserInputStep,
  UserInputRequest,
  UserInputStepAnswer,
  UserInputResolution
} from "./user-input-tool-handlers.js";
import type { UserInputRequest, UserInputResolution } from "./user-input-tool-handlers.js";
import type { WebFetchPageResult } from "../../web/web-fetch-result.js";
import type { SkillLoadAck } from "./skill-loader-tool-handlers.js";

export interface BuiltinToolExecutorDeps
  extends SandboxRootSource, SessionMessageToolDeps, AnalysisKernelDeps, WorkbenchToolDeps {
  workspaceRoot: string;
  preferredEditFormat?: import("../../workspace-write/edit-guidance.js").PreferredEditFormat;
  webSearch: {
    search: (q: string, options?: SearchCallOptions) => Promise<string>;
    fetchUrl: (url: string, extraHeaders?: Record<string, string>) => Promise<WebFetchPageResult>;
    /** The icon of a page that was read (`web-page-favicon.ts`); absent = sources keep their letter. */
    favicon?: (page: WebFetchPageResult) => Promise<string | null>;
  };
  /** Goal-directed digest of long fetched pages. Null = use raw content; `WEB_DIGEST_NOT_RELEVANT` = nothing for the goal. */
  summarizeWebContent?: (content: string, goal: string, url: string) => Promise<string | null>;
  /** Local embedder for `web_fetch` passage ranking; unset when semantic embeddings are switched off. */
  passageEmbedder?: import("../../web/web-passage-select.js").PassageEmbedder;
  /** Capped planner / gap-analysis / evidence completion for deep_research. Null = heuristics. */
  runResearchPlanner?: ResearchPlanner;
  /** Fetch engine for web_fetch; read live per escalation. */
  getWebFetchEngine?: () =>
    "auto" | "donsetch-first" | "donsetch" | "crawl4ai" | "static" | undefined;
  /** Loads deferred MCP server tool schemas for the active task. */
  enableMcpServerForTask?: (server: string, reason?: string) => Promise<string>;
  /** Read-only integrations `deep_research` may search beside the web; the host decides which. */
  researchSearchSources?: () => readonly ResearchSearchSource[];
  /** `search_mcp_tools` / `call_mcp_tool` — the live MCP state lives in the controller. */
  mcpCapabilities?: McpCapabilityToolDeps;
  requestUserInput?: (request: UserInputRequest) => Promise<UserInputResolution | null>;
  /** Live run-goal snapshot for `request_run_goal`. */
  getRunGoalState?: () => { current: "change" | "investigate"; overrideCount: number } | null;
  /** Apply a run-goal override onto the active loop. */
  commitRunGoal?: (goal: "change" | "investigate", meta: { reason?: string }) => void;
  /**
   * Absolute path of the image the user attached to the current turn, or null.
   * Attachments reach the model as pixels, not a path, so image-to-image on an
   * attached photo needs the runtime to supply the path (see use_attached_image).
   */
  getLatestAttachmentImagePath?: () => string | null;
  /**
   * Absolute paths of all documents attached to the current user turn.
   * `run_analysis` uses these when no explicit file(s) are supplied.
   */
  getAttachmentDocumentPaths?: () => string[];
  getLatestAttachmentDocumentPath?: () => string | null;
  memoryService?: MemoryService;
  /** Live memory switch (the Mokun Chat space opts in); absent = memory follows `memoryService`. */
  memoryAvailable?: () => boolean;
  /** One-time opt-in offer when a save meets the switch off (`handlers/memory-tool-handlers.ts`). */
  offerMemory?: () => Promise<MemoryOfferVerdict>;
  workspaceHash?: string;
  memoryWorkspaceHashes?: string[];
  /** The project's other chats, for `list_project_chats` / `read_project_chat`. */
  projectChats?: ProjectChatHistory;
  sessionId?: string;
  /** Incognito chat: durable tools are refused (`tools/durable-effects.ts`). */
  incognito?: boolean;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** Durable per-chat copy of an image a tool produced (a browser screenshot): the kept path. */
  keepToolImage?: (sessionId: string, sourcePath: string) => Promise<string>;
  /** Chat session marker: chat deliverable policy applies (`workspaceRoot` is the session folder). */
  chatDeliverableScope?: ChatDeliverableScope | null;
  /**
   * Active skill owns visual output — workspace creates must not be forced under
   * artifacts/ (skill-workspace-policy → skill_output/ owns that class).
   */
  skillOwnsOutput?: boolean;
  projectKnowledgeIndex?: KnowledgeIndex;
  projectKnowledgeSources?: ProjectKnowledgeSource[];
  /** Documents a read / scoped search just touched — the folder indexer takes them first. */
  noteDocumentsTouched?: (absPaths: string[]) => void;
  /** Checkpoint sink — snapshots file pre-images for Restore checkpoint. */
  checkpointManager?: WritePlaneCheckpointSink;
  /**
   * Greenfield / bootstrap stack inference. Optional — absent means
   * cold marker fallback over userMessage + the scanned spec text only.
   */
  getLatestUserMessage?: () => string | undefined;
  /**
   * What this run's scans are judged against: the session delta for quality-scan
   * Done-deny (god-file only on created/grown files) and the pre-run baseline
   * of `workspace_verify_project`.
   */
  getScanSession?: () => import("../../project-verify-baseline.js").ScanSession | undefined;
  /** First-write line-count snapshot — call with pre-write content (null = created). */
  noteSessionFileWriteBaseline?: (relPath: string, preWriteContent: string | null) => void;
  getWarmTurnSurface?: () =>
    import("../../../provider/warm-turn-surface.js").WarmTurnSurface | undefined;
  /** Compiler-grounded repair gate — rollback, stall detection, best-candidate hints. */
  codeRepairSession?: CodeRepairSession;
  /** Rebuilds the chat workspace summary after the agent edits the project manifest. */
  refreshChatWorkspaceContext?: () => Promise<void>;
  /** Host skill install owner for `synthesize_skill` (installs disabled for review). */
  installSynthesizedSkill?: InstallSynthesizedSkill;
  /** Version-pinned local documentation search (docsync). */
  docsyncService?: {
    search(
      query: string,
      options?: { tech?: string; version?: string; limit?: number }
    ): Promise<
      Array<{
        tech: string;
        version: string;
        slug: string;
        url: string;
        trust: string;
        heading: string;
        content: string;
        score: number;
      }>
    >;
  };
  /** Active skill packages for skill-relative file reads. */
  getActiveSkillPaths?: () => SkillPathLookup[];
  /** This chat's sandbox widenings: shell spawns run under them, a denial feeds them. */
  sandboxWidening?: SandboxWideningStore;
  /** Active skills plus the ones the design medium entry opened — what `read_skill_file` may read. */
  getReadableSkillPaths?: () => SkillPathLookup[];
  /** The design medium entry of `get_artifact_craft` (absent = the craft doctrine only). */
  designMediumEntry?: DesignMediumEntryDeps;
  /** Progressive disclosure: soft-cap excess reference/* preloads. */
  noteSkillFileRead?: (relativePath: string) => string | null;
  /** Progressive disclosure: a successful write the write plane observed (workspace-relative path). */
  noteDeliverableWrite?: (logicalPath: string) => void;
  /** Load a skill into the sticky session set (Claude-style). */
  loadSkill?: (skillIdOrName: string) => SkillLoadAck | Promise<SkillLoadAck>;
  /** This user's app as `mokun_app_status` reports it; absent = the host reports nothing. */
  readAppStatus?: () =>
    | import("../../../app-help/app-status.js").AppStatusSnapshot
    | Promise<import("../../../app-help/app-status.js").AppStatusSnapshot>;
  /** WS-K — cross-session write conflict plane (same repo, parallel sessions). */
  sessionWriteScope?: {
    repoRoot: string;
    onConflictWarning?: (warning: string) => void;
  };
}

function withoutParentWritePlanes(
  deps: BuiltinToolExecutorDeps,
  worktreeRoot: string
): BuiltinToolExecutorDeps {
  // The repair session snapshots baselines under the parent root; in a
  // worktree those would describe the wrong file. The parent's checkpoints see
  // only what the worktree merge never carries back.
  const {
    checkpointManager,
    sessionWriteScope: _writeScope,
    codeRepairSession: _repair,
    ...rest
  } = deps;
  return {
    ...rest,
    ...(checkpointManager
      ? { checkpointManager: outsideWorktreeSink(checkpointManager, worktreeRoot) }
      : {})
  };
}

/** Names dispatched inline in `executeBuiltinToolInner` rather than a domain handler. */
export const BUILTIN_INLINE_DISPATCH_TOOLS = [
  "deep_research",
  "synthesize_skill",
  "update_todo_list"
] as const;

export async function executeBuiltinTool(
  sessionDeps: BuiltinToolExecutorDeps,
  toolCall: ProviderToolCall
): Promise<string> {
  // A writing sub-agent's worktree: every handler resolves against it, and
  // nothing lands in the parent's checkpoints until the merge-back.
  const worktree = currentToolWorkspace();
  const deps: BuiltinToolExecutorDeps = worktree
    ? withoutParentWritePlanes({ ...sessionDeps, workspaceRoot: worktree.root }, worktree.root)
    : sessionDeps;
  // ── Write-tool choke point (covers main agent AND sub-agents) ─────────
  // Normalize arguments ONCE before governance/checkpointing/dispatch so
  // local-model tolerance and rewind protection share the same canonical object.
  // Unparseable arguments fail closed: no tool runs on invented defaults.
  const raw = toolCall.function.arguments?.trim() ?? "";
  const parsed = parseToolArgumentsStrict(raw, { toolName: toolCall.function.name });
  if (!parsed.ok) {
    return JSON.stringify({
      success: false,
      error: `${toolCall.function.name} arguments are not a valid JSON object (${parsed.error}). Nothing was executed — resend the call with a JSON object of arguments.`
    });
  }
  const normalizedArgs = parsed.args;
  const incognitoRefused = incognitoRefusal(
    resolveEffectiveSessionToolName(toolCall.function.name, normalizedArgs),
    deps.incognito,
    toolCall.function.name
  );
  if (incognitoRefused !== undefined) return incognitoRefused;
  const navigated = await handleNavigateTool(
    toolCall.function.name,
    normalizedArgs,
    (legacyName, forwarded) =>
      executeBuiltinTool(deps, {
        ...toolCall,
        function: { name: legacyName, arguments: JSON.stringify(forwarded) }
      }),
    deps.workspaceRoot
  );
  if (navigated !== null) return navigated;
  const normalizedToolCall: ProviderToolCall = {
    ...toolCall,
    function: {
      ...toolCall.function,
      arguments: JSON.stringify(normalizedArgs)
    }
  };

  return runUnderWritePlanes(deps, normalizedToolCall, normalizedArgs);
}

/**
 * Run one admitted call inside shell governance and the write plane: pre-images
 * before the write (fail closed when one cannot be captured), shell-activity
 * marking, then post-write diagnostics, fingerprints and diffs.
 */
async function runUnderWritePlanes(
  deps: BuiltinToolExecutorDeps,
  normalizedToolCall: ProviderToolCall,
  normalizedArgs: Record<string, unknown>
): Promise<string> {
  baselineGitControl(deps.workspaceRoot);
  const shellGovernance = await prepareShellGovernance({
    workspaceRoot: deps.workspaceRoot,
    toolCall: normalizedToolCall,
    normalizedArgs,
    ...(deps.checkpointManager ? { checkpointSink: deps.checkpointManager } : {}),
    ...(deps.sessionWriteScope && deps.sessionId
      ? {
          sessionWrites: {
            sessionId: deps.sessionId,
            repoRoot: deps.sessionWriteScope.repoRoot
          }
        }
      : {})
  });

  const writes = ToolWriteSession.begin(deps, normalizedToolCall.function.name, normalizedArgs, {
    shellMutationCovered: shellGovernance.mutationCovered === true
  });
  if (writes.refusal !== undefined) return writes.refusal;

  let result: string;
  try {
    result = await executeBuiltinToolInner(
      deps,
      normalizedToolCall,
      normalizedArgs,
      writes.session.handlerContext()
    );
  } catch (error) {
    // A handler-owned write the plane refused: the handler stopped before writing.
    if (!(error instanceof CheckpointRefusedError)) {
      invalidateDocumentFileListings();
      writes.session.abandon();
      throw error;
    }
    result = formatCheckpointRefusal(error);
  }
  result = await finalizeShellGovernance({
    workspaceRoot: deps.workspaceRoot,
    toolCall: normalizedToolCall,
    normalizedArgs,
    context: shellGovernance,
    output: result,
    onTouched: (relativePath) =>
      notifyWorkspaceAgentEdit(deps.workspaceRoot, relativePath, deps.sessionId ?? "")
  });
  if (!toolCallIsReadOnly(normalizedToolCall.function.name, normalizedArgs)) {
    invalidateDocumentFileListings();
  }
  return await writes.session.finish(result);
}

async function executeBuiltinToolInner(
  deps: BuiltinToolExecutorDeps,
  toolCall: ProviderToolCall,
  /** Pre-normalized args from the outer choke point — do not re-parse. */
  args: Record<string, unknown>,
  /** Write plane hook for handler-owned writers (per-file pre-images). */
  writeContext: HandlerWriteContext
): Promise<string> {
  const name = toolCall.function.name;
  const scope = createBuiltinCallScope(deps, writeContext);
  const { workspaceRoot } = scope;

  const controlResult = await dispatchControlTools(name, args, deps, scope);
  if (controlResult !== null) return controlResult;
  const readResult = await dispatchWorkspaceReadTools(name, args, deps, scope);
  if (readResult !== null) return readResult;
  const scanResult = await dispatchScanAndArtifactTools(name, args, deps, scope);
  if (scanResult !== null) return scanResult;
  const officeResult = await dispatchOfficeShellWriteTools(name, args, deps, scope);
  if (officeResult !== null) return officeResult;

  const webToolDeps = buildWebToolDeps(deps, scope);
  const webResult = await handleWebTool(name, workspaceRoot, args, webToolDeps);
  if (webResult !== null) return webResult;

  if (name === "deep_research") {
    return await runDeepResearch(args, workspaceRoot, {
      ...webToolDeps,
      ...(deps.runResearchPlanner ? { runResearchPlanner: deps.runResearchPlanner } : {}),
      ...(deps.getLatestUserMessage ? { getUserRequest: deps.getLatestUserMessage } : {}),
      ...(deps.researchSearchSources ? { researchSearchSources: deps.researchSearchSources } : {})
    });
  }

  const analysisResult = await dispatchAnalysisTool(name, args, deps, scope);
  if (analysisResult !== null) return analysisResult;

  if (name === "synthesize_skill") {
    return await handleSynthesizeSkill(args, deps.installSynthesizedSkill);
  }

  const knowledgeResult = await dispatchKnowledgeTools(name, args, deps, scope);
  if (knowledgeResult !== null) return knowledgeResult;

  if (name === "update_todo_list") {
    return handleTodoToolCall(name, args)!;
  }

  const editResult = await dispatchDeliverableEditTools(name, args, deps, scope);
  if (editResult !== null) return editResult;

  throw new Error(`Unsupported tool: ${name}`);
}
