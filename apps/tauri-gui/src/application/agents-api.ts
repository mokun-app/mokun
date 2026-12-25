/**
 * The agent routes of the runtime (`packages/runtime/src/agent/agent-runs/agents-wire.ts`)
 * as typed calls over `ChatStore.executeRaw` — the same path every runtime
 * method takes (`RuntimeClient.execute` → Tauri invoke). Answers are decoded
 * by `domain/agents.ts`; a failure is a message, never a throw. A run's own
 * chat is addressed with `sessionId` (`resolvePermission`, `cancel` are
 * session-scoped), not the displayed one.
 */

import type { AgentDefinitionWire, AgentWriteScope } from "../domain/agent-editor.js";
import type { AgentInboxFilter } from "../domain/agent-inbox.js";
import {
  readAgentListing,
  readAgentRuns,
  readAgentsStatus,
  type AgentListing,
  type AgentTrust,
  type AgentRunView,
  type AgentsStatusView
} from "../domain/agents.js";
import {
  readAgentCheck,
  readAgentTemplates,
  readChatAgentSeed,
  type AgentCheckView,
  type AgentTemplateView
} from "../domain/agent-templates-wire.js";
import { moveAgentCall, runAgentCall, saveAgentCall, type MoveEnd } from "./agents-api-calls.js";
import { createAgentLookups, type AgentLookupsApi } from "./agents-lookups-api.js";
import {
  failure,
  projectParam,
  type AgentsExecutor,
  type AgentsResult
} from "./agents-api-support.js";
import { isRecord } from "../domain/is-record.js";
import { activeUiLocale, uiText } from "../i18n/ui-text.js";

export type { AgentsExecutor, AgentsResult } from "./agents-api-support.js";
export type { GrantsDescriptionView } from "./agents-lookups-api.js";

export interface AgentRunRequest {
  name: string;
  projectId?: string | null;
  test?: boolean;
  /** A watched run: write- and delete-class calls are simulated; an MCP tool asks first. */
  dryRun?: boolean;
  /** With `dryRun`: run this unsaved form instead of the saved agent `name` (nothing is written, no trust needed). */
  draft?: { definition: AgentDefinitionWire; scope: AgentWriteScope };
  extraText?: string;
  /** Started from outside the app (a deep link): the run's origin says so. */
  external?: boolean;
  /** Attachment ids of the composer's drafts for the run's first message. */
  attachments?: readonly string[];
  /** The chat the `@` was typed in: it gets the runtime's "started" notice. */
  fromSessionId?: string | null;
}

/** What "make an agent from this chat" starts from. */
export interface ChatAgentSeed {
  firstUserMessage?: string;
  toolNames: string[];
}

/** What a save is conditional on (the runtime refuses with `agent_exists` / `agent_changed`). */
export interface SavePrecondition {
  /** A new agent: a file that already holds the name is refused. */
  create?: boolean;
  /** `trustDigest` of the definition the editor loaded: a file that changed since is refused. */
  expectedDigest?: string;
}

export interface AgentsApi extends AgentLookupsApi {
  list(projectId: string | null): Promise<AgentsResult<AgentListing>>;
  /** The automations of every project in one call (`allProjects`), each with its home. */
  listAll(): Promise<AgentsResult<AgentListing>>;
  save(
    input: {
      scope: AgentWriteScope;
      /** A project, `null` for none, `undefined` for the project on screen. */
      projectId: string | null | undefined;
      definition: AgentDefinitionWire;
    } & SavePrecondition
  ): Promise<AgentsResult<{ trust?: AgentTrust }>>;
  /** Moves a definition to another home project, or between "this project only" and every project. */
  move(input: {
    name: string;
    from: MoveEnd;
    to: MoveEnd;
  }): Promise<AgentsResult<{ trust?: AgentTrust }>>;
  remove(input: {
    scope: AgentWriteScope;
    projectId: string | null;
    name: string;
  }): Promise<AgentsResult<null>>;
  /** Starts a run chat; resolves to its session id. */
  run(request: AgentRunRequest): Promise<AgentsResult<string>>;
  addGrant(input: {
    name: string;
    scope: AgentWriteScope;
    projectId: string | null;
    rule: string;
  }): Promise<AgentsResult<null>>;
  status(): Promise<AgentsResult<AgentsStatusView>>;
  /**
   * Answers the ask a waiting run is parked on. `askId` is the ask the user saw
   * (`waiting.askId`): the runtime refuses an answer for another ask as stale.
   */
  answerPermission(
    sessionId: string,
    allowed: boolean,
    askId?: string
  ): Promise<AgentsResult<null>>;
  /** Ends a run. */
  cancelRun(sessionId: string): Promise<AgentsResult<null>>;
  /** The Results inbox, newest first. */
  inbox(filter: AgentInboxFilter, projectId: string | null): Promise<AgentsResult<AgentRunView[]>>;
  /** The recorded runs of one agent, newest first. */
  runs(name: string, projectId: string | null): Promise<AgentsResult<AgentRunView[]>>;
  /** Pauses or resumes one agent's schedule and folder starts. */
  setPaused(input: {
    name: string;
    scope: AgentWriteScope;
    projectId: string | null;
    paused: boolean;
  }): Promise<AgentsResult<null>>;
  /** Pauses or resumes every agent's schedule and folder starts. */
  setAllPaused(paused: boolean): Promise<AgentsResult<null>>;
  /** "Check now": the unattended-start preflight, starting nothing. */
  check(name: string, projectId: string | null): Promise<AgentsResult<AgentCheckView>>;
  /** Records that the user reviewed the file's powers (`digest` is the `trustDigest` they saw). */
  trust(input: {
    name: string;
    projectId: string | null;
    digest: string;
  }): Promise<AgentsResult<null>>;
  /** The bundled templates in the UI language. */
  templates(locale: string): Promise<AgentsResult<AgentTemplateView[]>>;
  /** The chat's true first user message and the tools it used. */
  chatSeed(sessionId: string): Promise<AgentsResult<ChatAgentSeed>>;
}

/** `resolvePermission`'s refusal of an answer that belongs to an ask that is no longer pending. */
const STALE_ASK = "stale_ask";

async function listCall(
  execute: AgentsExecutor,
  scope: { projectId?: string } | { allProjects: true }
): Promise<AgentsResult<AgentListing>> {
  const outcome = await execute("listAgents", { ...scope, locale: activeUiLocale });
  const error = failure(outcome, uiText("agents.errors.load"));
  const listing = outcome.kind === "ok" ? readAgentListing(outcome.result) : null;
  return error === null && listing
    ? { ok: true, value: listing }
    : { ok: false, error: error ?? uiText("agents.errors.load") };
}

export function createAgentsApi(execute: AgentsExecutor): AgentsApi {
  const done = async (
    method: string,
    params: unknown,
    fallback: string,
    options?: { sessionId?: string }
  ): Promise<AgentsResult<null>> => {
    const outcome = await (options ? execute(method, params, options) : execute(method, params));
    const error = failure(outcome, fallback);
    return error === null ? { ok: true, value: null } : { ok: false, error };
  };
  const runList = async (
    method: string,
    params: unknown
  ): Promise<AgentsResult<AgentRunView[]>> => {
    const outcome = await execute(method, params);
    const error = failure(outcome, uiText("agents.errors.load"));
    const runs = outcome.kind === "ok" ? readAgentRuns(outcome.result) : null;
    return error === null && runs
      ? { ok: true, value: runs }
      : { ok: false, error: error ?? uiText("agents.errors.load") };
  };
  return {
    ...createAgentLookups(execute),
    list: (projectId) => listCall(execute, projectParam(projectId)),
    listAll: async () => {
      const listed = await listCall(execute, { allProjects: true });
      return listed.ok ? { ok: true, value: { ...listed.value, all: true } } : listed;
    },
    save: (input) => saveAgentCall(execute, input),
    move: (input) => moveAgentCall(execute, input),
    remove: ({ scope, projectId, name }) =>
      done(
        "deleteAgent",
        { scope, ...projectParam(projectId), name },
        uiText("agents.errors.delete")
      ),
    run: (request) => runAgentCall(execute, request),
    addGrant: ({ name, scope, projectId, rule }) =>
      done(
        "addAgentGrant",
        { name, scope, ...projectParam(projectId), rule },
        uiText("agents.errors.grant")
      ),
    async status() {
      const outcome = await execute("getAgentsStatus", undefined);
      const error = failure(outcome, uiText("agents.errors.load"));
      return error === null && outcome.kind === "ok"
        ? { ok: true, value: readAgentsStatus(outcome.result) }
        : { ok: false, error: error ?? uiText("agents.errors.load") };
    },
    async answerPermission(sessionId, allowed, askId) {
      // An allow without the ask the user saw would approve whichever ask is pending.
      if (allowed && !askId) return { ok: false, error: uiText("agents.waiting.noAskId") };
      const outcome = await execute(
        "resolvePermission",
        { allowed, ...(askId ? { toolCallId: askId } : {}) },
        { sessionId }
      );
      // Older and newer runtimes put the cause in `error`, `reason` or both.
      if (
        outcome.kind === "ok" &&
        isRecord(outcome.result) &&
        (outcome.result.error === STALE_ASK || outcome.result.reason === STALE_ASK)
      ) {
        return { ok: false, error: uiText("agents.waiting.stale") };
      }
      const error = failure(outcome, uiText("agents.errors.answer"));
      if (error !== null) return { ok: false, error };
      if (outcome.kind === "ok" && !(isRecord(outcome.result) && outcome.result.success === true)) {
        return { ok: false, error: uiText("agents.waiting.gone") };
      }
      return { ok: true, value: null };
    },
    cancelRun: (sessionId) =>
      done("cancel", undefined, uiText("agents.errors.answer"), { sessionId }),
    inbox: (filter, projectId) => runList("listAgentInbox", { filter, ...projectParam(projectId) }),
    runs: (name, projectId) => runList("listAgentRuns", { name, ...projectParam(projectId) }),
    setPaused: ({ name, scope, projectId, paused }) =>
      done(
        "setAgentPaused",
        { name, scope, ...projectParam(projectId), paused },
        uiText("agents.pause.failed")
      ),
    setAllPaused: (paused) => done("setAgentsPaused", { paused }, uiText("agents.pause.failed")),
    trust: ({ name, projectId, digest }) =>
      done(
        "trustAgentDefinition",
        { name, ...projectParam(projectId), digest },
        uiText("agents.trust.failed")
      ),
    async check(name, projectId) {
      const outcome = await execute("checkAgent", { name, ...projectParam(projectId) });
      const error = failure(outcome, uiText("agents.check.failed"));
      const checked = outcome.kind === "ok" ? readAgentCheck(outcome.result) : null;
      return error === null && checked
        ? { ok: true, value: checked }
        : { ok: false, error: error ?? uiText("agents.check.failed") };
    },
    async templates(locale) {
      const outcome = await execute("listAgentTemplates", { locale });
      const error = failure(outcome, uiText("agents.templates.failed"));
      return error === null && outcome.kind === "ok"
        ? { ok: true, value: readAgentTemplates(outcome.result) }
        : { ok: false, error: error ?? uiText("agents.templates.failed") };
    },
    async chatSeed(sessionId) {
      const outcome = await execute("getChatAgentSeed", { sessionId });
      const error = failure(outcome, uiText("agents.fromChat.failed"));
      const seed = outcome.kind === "ok" ? readChatAgentSeed(outcome.result) : null;
      return error === null && seed
        ? { ok: true, value: seed }
        : { ok: false, error: error ?? uiText("agents.fromChat.failed") };
    }
  };
}
