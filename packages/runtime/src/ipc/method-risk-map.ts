import { IpcRequestError } from "./ipc-request-error.js";

/**
 * The IPC methods a companion / remote client (the iOS app) may call: its
 * chat surface — sessions and projects as records, the conversation, answers
 * to asks, per-chat model / thinking / approval mode, attachments as inline
 * data. Anything else is refused: a method is available to the phone only
 * when it is listed here, so a new method starts local-only.
 *
 * Everything the phone must not reach stays out: it reaches this Mac's
 * paths, processes, credentials or consent (inspector shells, file reads and
 * writes, MCP / skill / plugin / hook installs and trust, permission rules and
 * whole-settings writes, backups, folder grants, the browser pane's cookies, element
 * picker and workflows, the Design tab's editing, memory edits). The phone reads
 * designs and comments on them: the page listing, thumbnails and comment pins. The browser pane's page view
 * is driven with this Mac's web sign-ins: cookies stay on the Mac, but pages the
 * owner is signed in to are reachable from the phone. `setApprovalMode` is allowed:
 * the phone already answers every ask (`resolvePermission`), so a mode adds no
 * capability it lacks.
 */
export const IPC_COMPANION_METHODS: ReadonlySet<string> = new Set<string>([
  // Sessions and projects (records, not paths).
  "listSessions",
  "createSession",
  "searchEverything",
  "switchSession",
  "renameSession",
  "deleteSession",
  "setSessionArchived",
  "setSessionPinned",
  "deleteProject",
  "createChatProject",
  "updateChatProject",
  "getChatProject",
  "markChatProjectViewed",
  "listProjects",
  "listCodeProjects",
  "wakeCodeProject",
  "revokeOwnDevice",
  "peekSession",
  "loadSession",
  "fetchTurnDetails",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "fetchOlderMessages",
  "exportSession",
  // The conversation.
  "sendMessage",
  "clearComposerQueue",
  "updateComposerQueue",
  "steerComposerQueue",
  "setApprovalMode",
  "resolvePlanApproval",
  "rewindTo",
  "revertCheckpointFile",
  "regenerateResponse",
  "editUserMessage",
  "refreshWorkspaceSummary",
  "cancel",
  "resume",
  "clearMessages",
  // Answers to asks the chat raised.
  "resolvePermission",
  "resolveUserInput",
  "chooseInlineWidgetReply",
  // The user's edit of an e-mail card: text on the message, nothing is sent.
  "updateEmailDraft",
  // The Library: every project's files as records (`projectLibraryListing` drops the Mac paths); a file
  // opens through the artifacts route of a chat of its project. Keep, delete and In context stay local.
  "listProjectArtifacts",
  // Designs, read and commented on: the page listing, a page's picture and its comment pins.
  // Pages are chat-relative refs inside one chat's folder (the artifacts route's rule); editing,
  // exporting and sharing stay local.
  "listChatArtifactPreviews",
  "getDesignPageThumbnail",
  "listArtifactComments",
  "updateArtifactComments",
  "sendArtifactComments",
  // Attachments (inline data only — see `assertIpcMethodAuthorized`).
  "attach",
  "detach",
  // The browser pane's page view: address bar, touch input and page prompts.
  // Cookies, the element picker, workflows and recording stay local.
  "browserPaneNavigate",
  "browserPaneInput",
  "browserPaneResize",
  "browserPanePrompt",
  // The pane's start page: servers and recent pages only (`projectLaunchpad`); scripts stay local.
  "browserPaneLaunchpad",
  // Whether a chat link is one of this chat's dev servers: localhost URLs only, no scripts or paths.
  "browserPaneDevOrigins",
  // The drawer's badges: counts and the cursor only (`projectDevtools`); rows and "An Chat" stay local.
  "browserPaneDevtools",
  // "Selbst steuern" / "Weiter": the phone may take the page from the agent as it may touch it.
  "browserPaneDrive",
  // "Always allow" on an approval chip, as the Mac's chip does: the runtime checks the
  // value against what the pending ask offered (`companion-remember.ts`).
  "addAllowedCommands",
  "allowMcpTools",
  // Talk mode: the phone recognizes and speaks on its own device (`output: "text"`), the Mac
  // runs the answer. Consent to the model terms is stored here, as the settings route does.
  // Read-aloud is the same: `speechSynthesize` streams the speakable chunks (`output: "text"`
  // only) and the phone speaks them itself. Voice and pace are two bounded
  // values every client shares, written on their own route.
  "speechStatus",
  "speechSetPreferences",
  "speechSynthesize",
  "speechCancel",
  "speechAcceptTerms",
  "talkStart",
  "talkStop",
  "talkSubmit",
  "talkPlayback",
  "talkInterrupt",
  // Per-chat choices and read-only lists the composer shows.
  "setModel",
  "setChatThinkingMode",
  "getThinkingVariants",
  "getSettings",
  "listComposerCommands",
  "listMcpServers",
  // Agents: read the roster and the results inbox, start a run (a chat under the
  // agent's own grants and the phone's usual asks), pause one or all. Writing a
  // definition and `addAgentGrant` (a standing permission rule that outlasts the
  // single ask `resolvePermission` answers) stay local.
  "listAgents",
  "listAgentInbox",
  "getAgentsStatus",
  "runAgent",
  "setAgentPaused",
  "setAgentsPaused"
]);

export type CompanionSurface = "chat" | "code";

/**
 * The chat-surface methods the phone runtime answers itself: the code projects and their
 * wake live with the pairing and the wake queue. Every other call goes on to the runtime
 * that hosts the conversation.
 */
export const COMPANION_GATEWAY_METHODS: ReadonlySet<string> = new Set([
  "listCodeProjects",
  "wakeCodeProject",
  "revokeOwnDevice"
]);

/**
 * What a code runtime's companion listener drops from the chat surface: chat-project
 * records, the agent / automation methods (they serve the chat space), the gateway's
 * own methods and the design methods (comment pins of a code session address
 * workspace files there).
 */
const COMPANION_CODE_OMITTED: ReadonlySet<string> = new Set([
  ...COMPANION_GATEWAY_METHODS,
  "listProjectArtifacts",
  "listChatArtifactPreviews",
  "getDesignPageThumbnail",
  "listArtifactComments",
  "updateArtifactComments",
  "sendArtifactComments",
  "deleteProject",
  "createChatProject",
  "updateChatProject",
  "getChatProject",
  "markChatProjectViewed",
  "listProjects",
  "listAgents",
  "listAgentInbox",
  "getAgentsStatus",
  "runAgent",
  "setAgentPaused",
  "setAgentsPaused"
]);

/**
 * What only a code runtime's companion listener adds: reading a file of the code
 * chat's repo or working folder (a changed file, a link in an answer). Never a
 * dot path, judged after symlinks (`readWorkspaceFile` for the companion tier);
 * listing, search and every write stay the desktop's.
 */
const COMPANION_CODE_ONLY: ReadonlySet<string> = new Set(["readWorkspaceFile"]);

const COMPANION_CODE_METHODS: ReadonlySet<string> = new Set([
  ...[...IPC_COMPANION_METHODS].filter((method) => !COMPANION_CODE_OMITTED.has(method)),
  ...COMPANION_CODE_ONLY
]);

/** The methods a companion client may call on this surface; the chat surface is `IPC_COMPANION_METHODS`. */
export function companionMethodsFor(surface: CompanionSurface): ReadonlySet<string> {
  return surface === "code" ? COMPANION_CODE_METHODS : IPC_COMPANION_METHODS;
}

/** Params that name a Mac path or grant access to one: refused for a companion client. */
const COMPANION_FORBIDDEN_PARAMS: Readonly<Record<string, readonly string[]>> = {
  // A phone starts a chat in a chat project by `chatProjectId` (resolved to its folder on
  // the Mac), or an incognito one. A path, a git worktree or a background start are the
  // desktop's calls.
  // `projectId` belongs to the code surface's listener, never the chat one.
  createSession: ["workspaceRoot", "useWorktree", "branchName", "background", "projectId"],
  // The tree listing carries every project's folders; a phone's list stays the project-grouped one.
  listSessions: ["scope", "includeDesigns", "includeArchivedProjects"],
  // The page over every project is the desktop's; a phone lists its own project's automations.
  listAgents: ["allProjects"],
  // The file list of the code workspace is the desktop's, as `listWorkspaceFiles` is.
  searchEverything: ["workspaceFiles"],
  // `readOnlyPaths` / `documents` grant the chat read access to Mac paths (the
  // grants `attachChatProjectReadOnlyPath` / `attachChatProjectDocument` gate);
  // `memoryLinks` makes the project's chats read the memories of any Mac folder;
  // `design` / `designSystem` are the desktop-only Design tab's project facts.
  updateChatProject: ["readOnlyPaths", "documents", "memoryLinks", "design", "designSystem"],
  createChatProject: ["design", "designSystem"],
  // The project of a command grant is the one the ask came from (`companion-remember.ts`).
  addAllowedCommands: ["workspaceRoot"],
  // A file-chooser answer names absolute Mac paths to upload to the page.
  browserPanePrompt: ["files"]
};

/**
 * On the code surface a method with a row here takes exactly these params (all required):
 * a new code chat names its project by id, never a path, worktree or branch.
 */
const COMPANION_CODE_EXACT_PARAMS: Readonly<Record<string, readonly string[]>> = {
  createSession: ["projectId"]
};

/** `runAgent` params a companion client may not set. */
const COMPANION_FORBIDDEN_RUN_PARAMS: readonly string[] = [
  "external",
  "test",
  "dryRun",
  "fromSessionId",
  "attachments",
  "definition",
  "scope"
];

/**
 * Every HTTP route `IpcServer.route` serves, with what a companion client gets
 * from it. A route without a row here fails `method-risk-map.inventory.test.ts`.
 */
export const IPC_HTTP_ROUTE_TIER_DECISIONS: Readonly<Record<string, string>> = {
  "/health": "liveness and protocol numbers only",
  "/api/state": "state snapshot built for the tier (IpcStateBroadcaster)",
  "/api/activity":
    "busy / tasks / downloading booleans and one work word; the names of what runs go to local clients only; read from the owners without a snapshot",
  "/api/action": "every method passes assertIpcMethodAuthorized and projectIpcResultForTier",
  "/api/models": "model ids the composer lists",
  "/api/artifacts/":
    "chat folders only: the companion view has no granted folders, so @fs/ resolves nothing",
  "/api/speech/models":
    "manifest of the on-device speech model files (names, sizes, sha256): public model weights, no user data; the phone downloads them once",
  "/api/speech/models/":
    "one speech model file of that manifest, streamed with byte ranges; only names the manifest lists resolve",
  "/api/speech/stream/":
    "frames of a stream this client's own talkStart or speechSynthesize opened (text chunks; the unguessable stream id is the capability)",
  "/api/speech/talk/":
    "microphone upload of a client without on-device recognition: local clients only, a phone recognizes on-device",
  "/api/speech/dictate":
    "one recorded utterance to text for a client without on-device recognition: local clients only, a phone recognizes on-device",
  "/api/diagnostics/export": "refused: the support bundle is for this Mac's clients only",
  "/api/browser-pane/frame":
    "the pane's page view; what it may open is bounded by browserPaneNavigate (web pages only)"
};

/**
 * Routes that only look at the runtime: polling them is not use of it, so they neither keep it
 * alive nor restart its idle grace.
 */
export const IPC_OBSERVING_ROUTES: ReadonlySet<string> = new Set(["/health", "/api/activity"]);

export type IpcClientAuthTier = "local" | "companion";

function refuse(message: string): never {
  throw new IpcRequestError(403, message);
}

export function assertIpcMethodAuthorized(
  method: string,
  tier: IpcClientAuthTier,
  params?: unknown,
  surface: CompanionSurface = "chat"
): void {
  if (tier === "local") return;
  const input =
    typeof params === "object" && params !== null ? (params as Record<string, unknown>) : {};
  if (method === "attach") {
    if (typeof input.data === "string" && input.data.length > 0 && input.path === undefined) {
      return;
    }
    refuse(`Companion attachments require inline data and may not reference a Mac path: ${method}`);
  }
  if (!companionMethodsFor(surface).has(method)) {
    refuse(`Method not allowed for companion client: ${method}`);
  }
  // The archive envelope is the stored record itself (workspace, worktree, grants): a phone reads the transcript formats.
  if (method === "exportSession" && input.format === "json") {
    refuse(`Method not allowed for companion client: ${method} may not export the stored record`);
  }
  // A phone starts a normal run: dry runs and tests change what a run may do,
  // `external` and `fromSessionId` claim an origin only this Mac's clients have.
  if (method === "runAgent") {
    const claimed = COMPANION_FORBIDDEN_RUN_PARAMS.find((key) => input[key] !== undefined);
    if (claimed) refuse(`Method not allowed for companion client: runAgent may not set ${claimed}`);
  }
  const exact = surface === "code" ? COMPANION_CODE_EXACT_PARAMS[method] : undefined;
  if (exact) {
    const stray = Object.keys(input).find(
      (key) => !exact.includes(key) && input[key] !== undefined
    );
    if (stray) refuse(`Method not allowed for companion client: ${method} may not set ${stray}`);
    const missing = exact.find((key) => typeof input[key] !== "string" || input[key] === "");
    if (missing) refuse(`Method not allowed for companion client: ${method} needs ${missing}`);
    return;
  }
  // A phone speaks the chunks itself; the Mac does not stream audio to it.
  if ((method === "talkStart" || method === "speechSynthesize") && input.output !== "text") {
    refuse(`Method not allowed for companion client: ${method} needs output "text"`);
  }
  const forbidden = COMPANION_FORBIDDEN_PARAMS[method]?.find((key) => input[key] !== undefined);
  if (forbidden) {
    refuse(`Method not allowed for companion client: ${method} may not set ${forbidden}`);
  }
}
