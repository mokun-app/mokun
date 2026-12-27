// ── Agent IPC methods ───────────────────────────────────────────────────────
// The agent routes: their params and results, and the host that answers them.
import type { AgentHandleProblem } from "./agent-handle.js";
import type {
  AgentHomeParam,
  AgentSummaryWire,
  AgentWriteScope,
  AgentHomeRefusal,
  AgentRunBlockedWire,
  AgentDiagnosticWire,
  ScheduledWorkspaceWire,
  ScheduledWorkspacePlanWire
} from "./agents-wire.js";
import type { AgentDefinitionDiagnostic } from "../sub-agent/agent-definitions.js";
import type { AgentDefinitionInput } from "../sub-agent/agent-definition-writer.js";
import type { AgentTrustState } from "./agent-trust.js";
import type {
  AgentRunWire,
  AgentInboxFilter,
  AgentInboxRunWire,
  AgentsStatusWire
} from "./agent-run-wire.js";
import type { AgentTemplateWire } from "./agent-templates.js";
import type { AgentModelRef, AgentMode } from "../sub-agent/agent-definition-fields.js";
import type { AgentDraft, AgentDraftWarning } from "./agent-draft.js";
import type { TriggerPreview } from "./trigger-summary.js";
import type { AgentGrantsEditorDescription } from "./grant-sections.js";
import type { AgentGrantChange } from "./grant-edit.js";
import type { ModelServingSlots, ServingLane } from "../../provider/serving-slots.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";

export interface IpcAgentMethods {
  // Agents + triggers (`gui/agent-runs/`): one recipe file per agent, started
  // by `@`, a schedule or a folder; every run is its own chat.
  /** The agents of a chat project (its `.mokun/agents` + the app-wide ones + read-only imports). */
  listAgents: {
    params:
      | {
          projectId?: AgentHomeParam;
          /**
           * Every automation of every project this runtime serves (archived and design projects
           * excluded), each with its home; `projectId` is ignored and not echoed.
           */
          allProjects?: boolean;
          locale?: string;
        }
      | undefined;
    result: {
      success: boolean;
      projectId?: string;
      agents?: AgentSummaryWire[];
      diagnostics?: AgentDefinitionDiagnostic[];
      error?: string;
    };
  };
  /** Create or update a definition (`scope` picks the folder); read-only sources are refused. */
  saveAgent: {
    params: {
      scope: AgentWriteScope;
      /** The home project of a `project` definition (`null` = none); ignored for `user`, which has none. */
      projectId?: AgentHomeParam;
      definition: AgentDefinitionInput;
      /**
       * `trustDigest` of the definition the editor loaded. When the file on disk no longer
       * digests the same (a grant added elsewhere, a hand edit) the save is refused with
       * `agent_changed`. Absent = write without checking.
       */
      expectedDigest?: string;
      /** The editor is creating a new agent: a file that already holds the name is refused with `agent_exists`. */
      create?: boolean;
    };
    result: {
      success: boolean;
      path?: string;
      /** Why a precondition (`expectedDigest`, `create`) refused the save; clients word the code. */
      errorCode?: "agent_changed" | "agent_exists" | AgentHomeRefusal;
      /** Consent state of what was written; anything but `trusted` means the client shows the trust card. */
      trust?: AgentTrustState;
      error?: string;
    };
  };
  deleteAgent: {
    params: { scope: AgentWriteScope; projectId?: AgentHomeParam; name: string };
    result: { success: boolean; deleted?: boolean; error?: string };
  };
  /**
   * Move an automation to another home project (`to.projectId`, `null` = none) and/or between
   * "this project only" (`scope` `project`) and "callable from other projects" (`user`, home
   * none). The definition file moves byte for byte; run history stays with the old home, the
   * user's pause carries over. Refused (`errorCode`, nothing changed): `agent_not_found`,
   * `agent_exists` (the target holds the name), `agent_running` (a run is live or waiting),
   * `same_home`, `needs_trust` (a project definition not yet trusted may not become app-wide),
   * `callable_needs_no_project` (`user` scope with a project), or the project refusals.
   */
  moveAgent: {
    params: {
      name: string;
      from: { scope: AgentWriteScope; projectId?: AgentHomeParam };
      to: { scope: AgentWriteScope; projectId?: AgentHomeParam };
    };
    result: {
      success: boolean;
      path?: string;
      trust?: AgentTrustState;
      errorCode?:
        | "agent_not_found"
        | "agent_exists"
        | "agent_running"
        | "same_home"
        | "needs_trust"
        | "callable_needs_no_project"
        | AgentHomeRefusal;
      error?: string;
    };
  };
  /**
   * Start a run chat now. `test` marks a dry run the user watches: normal
   * approvals, no grants. Without `test` it is a manual run with the same
   * rules. An `@` mention sends `extraText`.
   */
  runAgent: {
    params: {
      name: string;
      projectId?: AgentHomeParam;
      extraText?: string;
      test?: boolean;
      /** Started from outside the app (CLI, deep link): the run's origin says so. */
      external?: boolean;
      /** Attachment ids (attachment plane) for the run's first message; unknown ids are refused. */
      attachments?: string[];
      /** The chat the user started it from: it gets a display-only "started" notice. */
      fromSessionId?: string;
      /**
       * A watched run that does not change anything: read-class tools run,
       * write- and delete-class tools are simulated and listed as `wouldDo`.
       * Implies `test`.
       */
      dryRun?: boolean;
      /**
       * `dryRun` only: run this unsaved definition (the editor's draft) instead of the
       * saved agent `name`. Validated like a save, written nowhere, no grants applied,
       * no trust needed. Refused without `dryRun` and for a companion client.
       */
      definition?: AgentDefinitionInput;
      /** With `definition`: the folder the draft would be saved to (default `project`). */
      scope?: AgentWriteScope;
    };
    result: {
      success: boolean;
      sessionId?: string;
      error?: string;
      /** `wrong_runtime`: the agent belongs to the chat runtime; the client routes the start there. */
      errorCode?: "wrong_runtime";
      /** Why the start was refused, as facts the client words (`needs_trust`, `agent_busy`, `folder_missing`, …). */
      blocked?: AgentRunBlockedWire;
    };
  };
  /** The recorded runs of one agent, newest first (skipped occurrences included). */
  listAgentRuns: {
    params: { name: string; projectId?: AgentHomeParam };
    result: { success: boolean; runs?: AgentRunWire[]; error?: string };
  };
  /**
   * "Immer erlauben": add `rule` to the agent's `grants` and apply the new
   * grants to its live unattended runs. The ask itself is answered with
   * `resolvePermission`.
   */
  addAgentGrant: {
    params: { name: string; scope: AgentWriteScope; projectId?: AgentHomeParam; rule: string };
    result: { success: boolean; grants?: string[]; error?: string };
  };
  /**
   * The user reviewed a project or imported definition and trusts its grants,
   * script and triggers. `digest` is the `trustDigest` they saw; a definition
   * that changed since is refused. Local clients only.
   */
  trustAgentDefinition: {
    params: { name: string; projectId?: AgentHomeParam; digest: string };
    result: { success: boolean; trust?: AgentTrustState; error?: string };
  };
  /**
   * Runs across agents, newest first. `projectId` limits it to that chat
   * project's agents plus the app-wide ones; without it every run is listed.
   * Opening a run chat reads it: there is no separate "mark read".
   */
  listAgentInbox: {
    params: { projectId?: string; filter: AgentInboxFilter; limit?: number };
    result: { success: boolean; runs?: AgentInboxRunWire[]; error?: string };
  };
  /** Pause or resume one agent (`paused` frontmatter); resuming skips the slots missed meanwhile. */
  setAgentPaused: {
    params: { name: string; scope: AgentWriteScope; projectId?: AgentHomeParam; paused: boolean };
    result: { success: boolean; error?: string };
  };
  /** Pause or resume every agent trigger of the app (`agentsPaused` setting). */
  setAgentsPaused: {
    params: { paused: boolean };
    result: { success: boolean; paused: boolean; error?: string };
  };
  /**
   * Doctor: run the unattended-start preflight now (model reachable, MCP
   * servers connected, trigger folders readable) and report; starts nothing.
   */
  checkAgent: {
    params: { name: string; projectId?: AgentHomeParam };
    result: {
      success: boolean;
      ok?: boolean;
      problems?: AgentDiagnosticWire[];
      /** Epoch ms. */
      checkedAt?: number;
      error?: string;
    };
  };
  getAgentsStatus: { params: undefined; result: AgentsStatusWire };
  /**
   * The true first user message of a chat and the tools it used, read from the
   * whole transcript (live or saved) for "make an agent from this chat".
   */
  getChatAgentSeed: {
    params: { sessionId: string };
    result: { success: boolean; firstUserMessage?: string; toolNames?: string[]; error?: string };
  };
  /** The bundled agent templates in the client's UI language (`locale`: BCP-47, default English). */
  listAgentTemplates: {
    params: { locale?: string } | undefined;
    result: { success: boolean; templates: AgentTemplateWire[] };
  };
  /**
   * Describe -> draft: one model call turns a free-text description into the
   * fields of a definition (nothing is saved). Parts that did not validate are
   * dropped and listed in `warnings`; `success: false` means the client falls
   * back to its plain pre-fill. `model` defaults to the app's default model.
   */
  draftAgent: {
    params: { text: string; projectId?: AgentHomeParam; locale?: string; model?: AgentModelRef };
    result: {
      success: boolean;
      draft?: AgentDraft;
      warnings?: AgentDraftWarning[];
      error?: string;
    };
  };
  /**
   * Validate a trigger as a definition file would read it (`kind`, `every`, `at`,
   * `cron`, `path` …), word it in `locale` and list the next `count` runs of a
   * schedule (default 5, at most 10). Clients keep no cron parser of their own.
   */
  previewAgentTrigger: {
    params: { trigger: Record<string, unknown>; count?: number; locale?: string };
    result: { success: boolean } & TriggerPreview;
  };
  /**
   * The grants as one sentence in `locale`, each rule with its label and an
   * `unused` verdict (a use on record at least 30 days old; `lastUsed`: rule ->
   * epoch ms), and the editor's `sections` (connections with their tools, folders,
   * web, commands, other). Local clients only. A connection is its allowed tools or
   * the server-wide rule (`allTools`); a tool's `hint` is what its server says about it
   * (`reads` / `destructive`), present only when it said so, and never decides what is allowed.
   * Every row carries its `rowId` and the `restore` change that gives it back; with `saved`
   * (the saved agent's grants) `diff` names the rows added, changed and removed since.
   */
  describeAgentGrants: {
    params: {
      grants: string[];
      saved?: string[];
      locale?: string;
      lastUsed?: Record<string, number>;
    };
    result: { success: boolean; error?: string } & Partial<AgentGrantsEditorDescription>;
  };
  /**
   * One editor change applied to `grants` by the runtime's rule grammar (the
   * single owner of rules <-> editor controls); returns the new grants, nothing is saved.
   * A change that cannot be made answers `success: false` with a `code` and `error`,
   * a sentence in the caller's language.
   */
  editAgentGrants: {
    params: { grants: string[]; change: AgentGrantChange };
    result: { success: boolean; grants?: string[]; code?: string; error?: string };
  };
  /**
   * Which of the given code workspaces have agents with schedule or folder
   * triggers, read from each `<path>/.mokun/agents` through the agent catalog
   * (clients parse nothing). Unreadable and relative paths are left out.
   */
  listScheduledWorkspaces: {
    params: { paths: string[]; slots?: number };
    result: {
      success: boolean;
      workspaces: ScheduledWorkspaceWire[];
      /** `paths` is ordered most recent first: the first `slots` keep-alive workspaces are kept. */
      plan: ScheduledWorkspacePlanWire;
      error?: string;
    };
  };
  /**
   * Where a model is served (local / remote / unknown), its server's parallel slots and the
   * verdict the picker shows: `warn` (a background run competes with the chat) and `gated`
   * (unattended runs wait their turn on this endpoint).
   */
  getModelServingSlots: {
    params: { provider: string; model: string };
    result: ModelServingSlots & ServingLane;
  };
  /** A free handle (`@name`) for a title: ASCII, valid, unique among the agents the project sees. */
  /**
   * A handle for `title`. With `handle` (what the person typed for a new
   * automation) also says whether it can be saved; `name` is then that handle
   * or a free one near it, and `reason` words the `problem` in the caller's language.
   */
  suggestAgentName: {
    params: { title: string; projectId?: AgentHomeParam; handle?: string };
    result: {
      success: boolean;
      name?: string;
      valid?: boolean;
      problem?: AgentHandleProblem;
      reason?: string;
      error?: string;
    };
  };
}

/**
 * The host side of the agent routes (the GUI server owns runs, the ledger and
 * the chat projects); the processor only forwards. `getModelServingSlots`
 * and `getAgentsStatus` is sync (it rides every state snapshot).
 */
export type AgentsHost = {
  [
    M in Exclude<
      keyof IpcAgentMethods,
      | "getModelServingSlots"
      | "getAgentsStatus"
      | "listAgentTemplates"
      | "describeAgentGrants"
      | "editAgentGrants"
      | "previewAgentTrigger"
    >
  ]: (
    params: IpcAgentMethods[M]["params"]
  ) => IpcAgentMethods[M]["result"] | Promise<IpcAgentMethods[M]["result"]>;
} & {
  /** The mode of an agent (`undefined` when unknown): the processor's tier check, not a route. */
  agentMode(params: { name: string; projectId?: AgentHomeParam }): AgentMode | undefined;
  /**
   * The MCP servers the permission editor offers, each tool with its access
   * class (read / write / delete, from the server's own annotations): the grant
   * routes read it, it is not a route.
   */
  listAgentPermissionCatalog(): { servers: PermissionCatalogServerWire[] };
  /** Cached; read on every state snapshot. A change reaches clients through `subscribeWorkbenchState`. */
  getAgentsStatus(params?: undefined): AgentsStatusWire;
};
