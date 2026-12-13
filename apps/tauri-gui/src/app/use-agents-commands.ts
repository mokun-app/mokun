/**
 * The Agents page's IO (destination page, Chat and Code tab): `listAgents`
 * for the served project while the page is on screen, reloaded when the
 * runtime's `agentsStatus` scalar moves; save / delete / run through
 * `application/agents-api.ts`; the waiting-run answers ("Only this time",
 * "Always allow", "End run") and opening a run's chat. The runtime owns
 * definitions, schedules and runs — nothing here plans or decides.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hasLinkConsent, linkScope, revokeLinks } from "../application/agent-link-consent.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { defaultStorage } from "../application/storage.js";
import { createAgentsApi, type AgentsApi, type AgentsResult } from "../application/agents-api.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { AgentDraft } from "../domain/agent-editor.js";
import {
  agentKey,
  readAgentsStatus,
  type AgentListing,
  type AgentModelRef,
  type AgentRunView,
  type AgentsStatusView,
  type AgentView,
  type AgentWaitingView,
  type ModelServingView
} from "../domain/agents.js";
import { type AgentCheckView } from "../domain/agent-templates-wire.js";
import type { ModelThinkingView } from "../domain/model-thinking.js";
import { uiText } from "../i18n/ui-text.js";
import { agentHomeProjects } from "../application/agent-home.js";
import { agentProjectId, openRunChat, runProjectIdOf } from "./agent-run-target.js";
import { answerWaiting, type WaitingAnswer } from "./agent-waiting-answers.js";
import { startPorts } from "./agent-chat-space-run.js";
import { useAgentWriteCommands, type SaveOptions } from "./use-agent-write-commands.js";
import { useAgentEditorServices, type AgentEditorServices } from "./use-agent-editor-services.js";
import { useAgentTemplates, type AgentTemplates } from "./use-agent-templates.js";
import { useAgentsInbox, type AgentsInbox } from "./use-agents-inbox.js";
export {
  agentProjectId,
  openRunChat,
  runProjectIdOf,
  type RunChatOpener
} from "./agent-run-target.js";
export type { WaitingAnswer } from "./agent-waiting-answers.js";

export interface AgentsCommandsInput {
  chatStore: ChatStore;
  view: ShellChatView;
  /** Only while the page is on screen does it list (and reload). */
  active: boolean;
  /** Code tab: no schedule / folder triggers are edited; the file's own are kept. */
  triggersHidden: boolean;
  /** The chat project the Chat tab serves (null: the code runtime's workspace). */
  activeProjectId: string | null;
  /** The workspace being served: the scope of a remembered link when no chat project is. */
  workspaceRoot?: string;
  projects: readonly ChatProjectSummary[];
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  /** Back to the chat/code surface. */
  leave: () => void;
  /** The Library page (where a delivered file is listed). */
  openLibrary: () => void;
  /** The MCP pane of the project group. */
  openConnectors: () => void;
  /** Code workspaces whose scheduled agents the shell could not keep a runtime for (over its limit). */
  keepAliveSkipped?: number;
  /** Code workspaces whose background runtime kept crashing and was given up on. */
  keepAliveFailed?: number;
}

export interface AgentsCommands {
  listing: AgentListing | null;
  loading: boolean;
  error: string | null;
  status: AgentsStatusView;
  triggersHidden: boolean;
  onRetry: () => void;
  /**
   * Resolves to an error message, null on success. `onSaved` fires once the save went through, with
   * the digest of what was written. `options` makes the save conditional (`create`, `expectedDigest`).
   */
  onSave: (
    draft: AgentDraft,
    onSaved?: (digest?: string) => void,
    options?: SaveOptions
  ) => Promise<string | null>;
  onDelete: (agent: AgentView) => Promise<string | null>;
  /** Saves the draft, starts a test run and opens its chat; `onSaved` fires once the save went through. */
  onTestRun: (
    draft: AgentDraft,
    onSaved?: (digest?: string) => void,
    options?: SaveOptions
  ) => Promise<string | null>;
  /** Saves the draft, starts a run (a test run when `test`) and opens its chat; a failed save starts nothing. */
  onSaveAndRun: (
    draft: AgentDraft,
    test: boolean,
    onSaved?: (digest?: string) => void,
    options?: SaveOptions
  ) => Promise<string | null>;
  /** Starts a run (a test run when `test`) of the saved agent as it is and opens its chat. */
  onRunSaved: (
    agent: Pick<AgentView, "name" | "source" | "projectId"> & { title?: string },
    test: boolean
  ) => Promise<string | null>;
  /** Dry-runs the form as it is, saving nothing (reads run, writes are simulated); resolves to its session id. */
  onDryRun: (draft: AgentDraft) => Promise<AgentsResult<string>>;
  /**
   * Saves a drafted agent, starts a dry run of it and opens that chat. A save that went through but
   * whose run could not start is reported to `report` and resolves to null (the agent exists).
   */
  /** An agent saved with powers nobody trusted yet: the page opens its editor on the trust card, once. */
  trustReview: string | null;
  clearTrustReview: () => void;
  onCreateAndSimulate: (
    draft: AgentDraft,
    report: (message: string) => void
  ) => Promise<string | null>;
  /** The runtime lookups of the permission editor, the trigger sheet and the describe card. */
  editor: AgentEditorServices;
  /** The projects an automation can live in; null in the code runtime, where it belongs to the workspace. */
  homes: ChatProjectSummary[] | null;
  /** How many scheduled code workspaces could not be kept running (0: all are). */
  keepAliveSkipped: number;
  /** How many could not be started or kept (the shell gave up after repeated crashes). */
  keepAliveFailed: number;
  /** Starts a run of a saved agent now and opens its chat. */
  onRunNow: (agent: AgentView) => Promise<string | null>;
  onAnswerWaiting: (waiting: AgentWaitingView, answer: WaitingAnswer) => Promise<string | null>;
  onOpenRun: (waiting: AgentWaitingView) => Promise<string | null>;
  /** Where the model is served (cached per model); null while unknown. */
  servingFor: (model: AgentModelRef) => Promise<ModelServingView | null>;
  /** The thinking levels a model offers (cached per model); null while unknown. */
  thinkingFor: (model: AgentModelRef) => Promise<ModelThinkingView | null>;
  /** The Results inbox with its filter. */
  inbox: AgentsInbox;
  /** Opens the chat of a finished run (reading it clears its unread dot). */
  onOpenInboxRun: (run: AgentRunView) => Promise<string | null>;
  /** The recorded runs of one agent, newest first (the editor's "Runs" panel). */
  loadRuns: (
    agent: Pick<AgentView, "name" | "source" | "projectId">
  ) => Promise<AgentsResult<AgentRunView[]>>;
  /** Pauses or resumes one agent; resolves to an error message, null on success. */
  onSetPaused: (agent: AgentView, paused: boolean) => Promise<string | null>;
  /** Pauses or resumes every agent. */
  onSetAllPaused: (paused: boolean) => Promise<string | null>;
  /** The runtime's template catalog with the connector states its hints need. */
  templates: AgentTemplates;
  /** The agent as the file has it now (the listing, reloaded); null when it cannot be read. */
  onReload: (agent: AgentView) => Promise<AgentView | null>;
  /** "Check now": the preflight of a saved agent, starting nothing. */
  onCheck: (agent: AgentView) => Promise<AgentsResult<AgentCheckView>>;
  /** "Trust this agent": records consent to the file's powers; resolves to an error message, null on success. */
  onTrust: (agent: AgentView) => Promise<string | null>;
  /** Whether an outside link may start this agent without asking, and forgetting that. */
  linkConsent: { allowed: (agent: AgentView) => boolean; revoke: (agent: AgentView) => void };
  onOpenLibrary: () => void;
  onOpenConnectors: () => void;
}

interface AgentListingState {
  listing: AgentListing | null;
  loading: boolean;
  error: string | null;
  /** Reloads the listing and resolves to it; null when it could not be read. */
  load: () => Promise<AgentListing | null>;
}

/** `listAgents` while the page is on screen, again whenever `statusValue` (the runtime's scalar) moves. */
function useAgentListing(
  api: AgentsApi,
  active: boolean,
  ready: boolean,
  statusValue: unknown,
  activeProjectId: string | null,
  /** The Chat tab lists the automations of every project; the code runtime its workspace's. */
  all: boolean
): AgentListingState {
  const [listing, setListing] = useState<AgentListing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(async (): Promise<AgentListing | null> => {
    const id = ++request.current;
    setLoading(true);
    const result = await (all ? api.listAll() : api.list(null));
    if (id !== request.current) return result.ok ? result.value : null;
    setLoading(false);
    if (result.ok) {
      setListing(result.value);
      setError(null);
    } else {
      setError(result.error);
    }
    return result.ok ? result.value : null;
  }, [api, all]);

  // Another project is another listing: start quiet, and drop an answer still on its way.
  useEffect(() => {
    request.current += 1;
    setListing(null);
    setError(null);
    setLoading(false);
  }, [activeProjectId, api]);

  useEffect(() => {
    if (!active || !ready) return;
    void load();
  }, [active, ready, load, statusValue, activeProjectId]);

  return { listing, loading, error, load };
}

/**
 * A lookup answered once per key; a failed one is forgotten, so the next ask tries again (a
 * cached failure would hide the answer for the whole session).
 */
function useLookupCache<T>(
  lookup: (model: AgentModelRef) => Promise<AgentsResult<T>>
): (model: AgentModelRef) => Promise<T | null> {
  const cache = useRef(new Map<string, Promise<T | null>>());
  return useCallback(
    (model) => {
      const key = `${model.provider}\n${model.id}`;
      const cached = cache.current.get(key);
      if (cached) return cached;
      const pending = lookup(model)
        .then((result) => (result.ok ? result.value : null))
        .catch(() => null)
        .then((value) => {
          if (value === null && cache.current.get(key) === pending) cache.current.delete(key);
          return value;
        });
      cache.current.set(key, pending);
      return pending;
    },
    [lookup]
  );
}

/** Where a model is served, asked once per model. */
function useServingCache(api: AgentsApi): AgentsCommands["servingFor"] {
  const lookup = useCallback((model: AgentModelRef) => api.servingSlots(model), [api]);
  return useLookupCache<ModelServingView>(lookup);
}

/** The thinking levels of a model, asked once per model. */
function useThinkingCache(api: AgentsApi): AgentsCommands["thinkingFor"] {
  const lookup = useCallback((model: AgentModelRef) => api.thinkingLevels(model), [api]);
  return useLookupCache<ModelThinkingView>(lookup);
}

/** The recorded runs of an agent, each stamped with the chat space that holds it. */
async function loadAgentRuns(
  api: AgentsApi,
  agent: Pick<AgentView, "name" | "source" | "projectId">,
  listing: AgentListing | null,
  projects: readonly ChatProjectSummary[]
): Promise<AgentsResult<AgentRunView[]>> {
  const result = await api.runs(agent.name, agentProjectId(agent, listing));
  if (!result.ok) return result;
  // A ledger row carries no project; the agent's own tells which chat space holds the run.
  const target = runProjectIdOf(agent, listing, projects);
  return {
    ok: true,
    value: result.value.map((run) => ({ ...run, ...(target ? { projectId: target } : {}) }))
  };
}

/** "Trust this agent" and the remembered "links may start it", both keyed on the served scope. */
function useAgentConsent(
  api: AgentsApi,
  listingProjectId: string | null,
  workspaceRoot: string,
  reload: () => Promise<unknown>
): Pick<AgentsCommands, "onTrust" | "linkConsent"> {
  const storage = useMemo(() => defaultStorage(), []);
  const [, setRevision] = useState(0);
  const onTrust = useCallback(
    async (agent: AgentView): Promise<string | null> => {
      if (!agent.trustDigest) return uiText("agents.trust.failed");
      const result = await api.trust({
        name: agent.name,
        projectId: agent.projectId ?? listingProjectId,
        digest: agent.trustDigest
      });
      if (!result.ok) return result.error;
      await reload();
      return null;
    },
    [api, listingProjectId, reload]
  );
  const linkConsent = useMemo(
    () => ({
      allowed: (agent: AgentView) =>
        hasLinkConsent(
          storage,
          linkScope(agent, agent.projectId ?? listingProjectId, workspaceRoot),
          agent.name
        ),
      revoke: (agent: AgentView) => {
        revokeLinks(
          storage,
          linkScope(agent, agent.projectId ?? listingProjectId, workspaceRoot),
          agent.name
        );
        setRevision((revision) => revision + 1);
      }
    }),
    [storage, listingProjectId, workspaceRoot]
  );
  return { onTrust, linkConsent };
}

export function useAgentsCommands(input: AgentsCommandsInput): AgentsCommands {
  const { chatStore, view, active, triggersHidden, activeProjectId } = input;
  const api: AgentsApi = useMemo(
    () =>
      createAgentsApi((method, params, options) => chatStore.executeRaw(method, params, options)),
    [chatStore]
  );
  const statusValue = view.stream.scalars.agentsStatus;
  const status = useMemo(() => readAgentsStatus(statusValue), [statusValue]);
  const { listing, loading, error, load } = useAgentListing(
    api,
    active,
    view.connection === "ready",
    statusValue,
    activeProjectId,
    !triggersHidden
  );
  const latest = useRef(input);
  latest.current = input;
  const servingFor = useServingCache(api);
  const thinkingFor = useThinkingCache(api);
  const inbox = useAgentsInbox(
    api,
    active,
    view.connection === "ready",
    statusValue,
    activeProjectId
  );
  const templates = useAgentTemplates(
    api,
    chatStore,
    active,
    view.connection === "ready",
    statusValue
  );
  // The project the lookups and a consent are read for: the listing's, else the one on screen.
  const projectId = listing?.projectId ?? (triggersHidden ? null : activeProjectId);
  const homes = useMemo(
    () => (triggersHidden ? null : agentHomeProjects(input.projects)),
    [triggersHidden, input.projects]
  );
  const ports = useMemo(() => startPorts(api), [api]);
  const editor = useAgentEditorServices(api, projectId);
  const consent = useAgentConsent(api, projectId, input.workspaceRoot ?? "", load);

  const write = useAgentWriteCommands({
    api,
    listing,
    triggersHidden,
    load,
    ports,
    projects: () => latest.current.projects,
    openChat: (sessionId, target) => openRunChat(latest.current, sessionId, target),
    revokeLink: consent.linkConsent.revoke
  });

  return {
    listing,
    loading,
    error,
    status,
    triggersHidden,
    onRetry: () => void load(),
    ...write.commands,
    trustReview: write.trustReview,
    clearTrustReview: write.clearTrustReview,
    editor,
    homes,
    keepAliveSkipped: input.keepAliveSkipped ?? 0,
    keepAliveFailed: input.keepAliveFailed ?? 0,
    onAnswerWaiting: (waiting, answer) => answerWaiting(api, listing, waiting, answer),
    onOpenRun: (waiting) =>
      openRunChat(latest.current, waiting.sessionId, waiting.projectId || null),
    servingFor,
    thinkingFor,
    inbox,
    onOpenInboxRun: (run) => openRunChat(latest.current, run.sessionId, run.projectId || null),
    loadRuns: (agent) => loadAgentRuns(api, agent, listing, latest.current.projects),
    templates,
    onReload: async (agent) => {
      const reloaded = await load();
      return reloaded?.agents.find((entry) => agentKey(entry) === agentKey(agent)) ?? null;
    },
    onCheck: async (agent) => {
      const result = await api.check(agent.name, agentProjectId(agent, listing));
      if (result.ok) void load();
      return result;
    },
    ...consent,
    onOpenLibrary: () => latest.current.openLibrary(),
    onOpenConnectors: () => latest.current.openConnectors()
  };
}
