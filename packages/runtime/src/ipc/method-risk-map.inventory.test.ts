import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { BROWSER_PANE_FRAME_PATH } from "./browser-pane-frame-route.js";
import { DIAGNOSTICS_EXPORT_PATH } from "./diagnostics-route.js";
import {
  IPC_COMPANION_METHODS,
  IPC_HTTP_ROUTE_TIER_DECISIONS,
  assertIpcMethodAuthorized,
  companionMethodsFor
} from "./method-risk-map.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import { IPC_COMPANION_SCRUBBED_METHODS } from "./companion-path-scrub.js";
import { IPC_PARAM_SHAPES } from "./param-shapes/index.js";

const FORBIDDEN = "forbidden";
const OWN_ID = "an id of this runtime's own record; no Mac path";
const FLAG = "a flag or number; names no location";
const TEXT = "free text for the chat; reads nothing from disk";
const INLINE_DATA = "inline data or its display name; nothing is read from a path";
const ATTACHMENT_IDS = "ids of attachments admitted earlier as inline data";

/**
 * The tier decision of every param a companion-allowed method declares, as
 * `method.param`. "forbidden" is proven below against `assertIpcMethodAuthorized`;
 * any other value is the reviewed reason the phone may send it. A new param
 * (or a new companion method) fails here until it is classified.
 */
const PARAM_DECISIONS: Readonly<Record<string, string>> = {
  "createSession.workspaceRoot": FORBIDDEN,
  "createSession.chatProjectId": "id of a chat project; the Mac resolves it to the folder",
  "createSession.useWorktree": FORBIDDEN,
  "createSession.branchName": FORBIDDEN,
  "createSession.background": FORBIDDEN,
  "createSession.incognito": FLAG,
  "createSession.projectId": FORBIDDEN,
  "listSessions.scope": FORBIDDEN,
  "listSessions.includeDesigns": FORBIDDEN,
  "listSessions.includeArchivedProjects": FORBIDDEN,
  "wakeCodeProject.projectId":
    "a listCodeProjects id; the Mac resolves it to its repo, a stranger id is `unknown`",
  "searchEverything.query": TEXT,
  "searchEverything.limit": FLAG,
  "searchEverything.fresh": FLAG,
  "searchEverything.scope": FLAG,
  "searchEverything.kinds": FLAG,
  "searchEverything.workspaceFiles": FORBIDDEN,
  "switchSession.id": OWN_ID,
  "renameSession.id": OWN_ID,
  "renameSession.title": TEXT,
  "deleteSession.id": OWN_ID,
  "setSessionArchived.id": OWN_ID,
  "setSessionArchived.archived": FLAG,
  "setSessionPinned.id": OWN_ID,
  "setSessionPinned.pinned": FLAG,
  "deleteProject.projectId": OWN_ID,
  "deleteProject.workspaceRoot":
    "the project's record key from listProjects; deletes Mokun's own data for it, no file outside",
  "createChatProject.name": TEXT,
  "createChatProject.icon": "a display glyph",
  "createChatProject.color": "a display colour",
  "createChatProject.summary": TEXT,
  "createChatProject.design": FORBIDDEN,
  "createChatProject.designSystem": FORBIDDEN,
  "createChatProject.brief": TEXT,
  "updateChatProject.id": OWN_ID,
  "updateChatProject.name": TEXT,
  "updateChatProject.icon": "a display glyph",
  "updateChatProject.color": "a display colour",
  "updateChatProject.instructions": TEXT,
  "updateChatProject.summary": TEXT,
  "updateChatProject.pinned": FLAG,
  "updateChatProject.archived": FLAG,
  "updateChatProject.memoryLinks": FORBIDDEN,
  "updateChatProject.documents": FORBIDDEN,
  "updateChatProject.readOnlyPaths": FORBIDDEN,
  "updateChatProject.design": FORBIDDEN,
  "updateChatProject.designSystem": FORBIDDEN,
  "getChatProject.id": OWN_ID,
  "markChatProjectViewed.projectId": OWN_ID,
  "listProjects.detail": FLAG,
  "listProjects.includeArchivedProjects": FLAG,
  "peekSession.id": OWN_ID,
  "peekSession.authored": FLAG,
  "loadSession.id": OWN_ID,
  "fetchTurnDetails.id": OWN_ID,
  "fetchTurnDetails.turnId": OWN_ID,
  "fetchTurnDetails.agentId": OWN_ID,
  "fetchMessageDetails.id": OWN_ID,
  "fetchMessageDetails.messageId": OWN_ID,
  "fetchMessageDetails.agentId": OWN_ID,
  "fetchSubAgentChat.id": OWN_ID,
  "fetchSubAgentChat.agentId": OWN_ID,
  "fetchOlderMessages.id": OWN_ID,
  "fetchOlderMessages.beforeOrder": FLAG,
  "fetchOlderMessages.limit": FLAG,
  "exportSession.id": OWN_ID,
  "exportSession.format":
    "an output format name; `json` (the stored record: workspace, worktree, grants) is refused, the transcript formats pass the path scrubber",
  "sendMessage.text": "chat text; # image references resolve inside the chat workspace only",
  "sendMessage.clientMessageId": OWN_ID,
  "sendMessage.attachments": ATTACHMENT_IDS,
  "sendMessage.chatMcpServers": "names of servers already configured; the phone lists them",
  "sendMessage.commandHint": "a composer command id",
  "sendMessage.goal": FLAG,
  "sendMessage.codeComments": "chat text: written into the message, no path is opened",
  "clearComposerQueue.id": OWN_ID,
  "updateComposerQueue.text": TEXT,
  "updateComposerQueue.id": OWN_ID,
  "updateComposerQueue.editing": "holds the user's own message back while it is reworded",
  "steerComposerQueue.id": OWN_ID,
  "setApprovalMode.mode": "a mode name; the phone already answers every ask",
  "resolvePlanApproval.messageId": OWN_ID,
  "resolvePlanApproval.decision": "an answer to the plan ask",
  "resolvePlanApproval.feedback": TEXT,
  "resolvePlanApproval.leaveOut": "ids of the plan's own steps; they only narrow the approval",
  "rewindTo.runId": OWN_ID,
  "rewindTo.onChanged": "a choice between two fixed answers",
  "revertCheckpointFile.runId": OWN_ID,
  "revertCheckpointFile.onChanged": "one fixed answer",
  "revertCheckpointFile.redo": "a flag: put the same recorded change back",
  "revertCheckpointFile.path":
    "a file the run's checkpoint recorded, resolved by the checkpoint manager inside its workspace",
  "regenerateResponse.userMessageId": OWN_ID,
  "regenerateResponse.assistantMessageId": OWN_ID,
  "editUserMessage.messageId": OWN_ID,
  "editUserMessage.text": TEXT,
  "editUserMessage.attachments": ATTACHMENT_IDS,
  "editUserMessage.chatMcpServers": "names of servers already configured; the phone lists them",
  "editUserMessage.commandHint": "a composer command id",
  "editUserMessage.keepOriginalAttachments": FLAG,
  "editUserMessage.goal": FLAG,
  "editUserMessage.restoreFiles": FLAG,
  "editUserMessage.onChanged": "a choice between two fixed answers",
  "resolvePermission.allowed": "the answer to the parked ask",
  "resolvePermission.rememberPathPrefix":
    "the label the phone read; companion-remember.ts maps it to the ask's own folder, anything else is dropped",
  "resolvePermission.rememberRule":
    "the rule the phone read; companion-remember.ts keeps it only when it is the ask's own offer",
  "resolvePermission.rememberMode":
    "applied only when the ask offered it (modeOnly) and only as accept-edits, for the chat that asked",
  "resolvePermission.toolCallId": OWN_ID,
  "resolveUserInput.id": OWN_ID,
  "resolveUserInput.answer": TEXT,
  "resolveUserInput.optionId": OWN_ID,
  "resolveUserInput.optionIds": OWN_ID,
  "resolveUserInput.customText": TEXT,
  "resolveUserInput.cancelled": FLAG,
  "resolveUserInput.back": FLAG,
  "resolveUserInput.then": "an enum",
  "resolveUserInput.stepIndex": "a number; only narrows which step an answer may land on",
  "chooseInlineWidgetReply.messageId": OWN_ID,
  "chooseInlineWidgetReply.item": FLAG,
  "chooseInlineWidgetReply.reply": FLAG,
  "updateEmailDraft.messageId": OWN_ID,
  "updateEmailDraft.draft":
    "address, subject and body text of the card; the runtime normalizes it and sends nothing",
  "listProjectArtifacts.projectId": OWN_ID,
  "listProjectArtifacts.scope": "an enum",
  "listChatArtifactPreviews.sessionId": OWN_ID,
  "listChatArtifactPreviews.scope": "an enum",
  "getDesignPageThumbnail.sessionId": OWN_ID,
  "getDesignPageThumbnail.path":
    "a chat-relative page ref; the page is resolved inside that chat's folder and refused outside it",
  "getDesignPageThumbnail.device": "a device name for the render size",
  "listArtifactComments.sessionId": OWN_ID,
  "listArtifactComments.path":
    "a chat-relative page ref, resolved inside that chat's folder; the code surface (`@fs/` mockups) never gets this method",
  "listArtifactComments.pinIds": OWN_ID,
  "updateArtifactComments.sessionId": OWN_ID,
  "updateArtifactComments.path":
    "a chat-relative page ref, resolved inside that chat's folder; the code surface never gets this method",
  "updateArtifactComments.baseRevision": FLAG,
  "updateArtifactComments.ops":
    "comment pin operations; text and an element selector, no location read",
  "updateArtifactComments.pinIds": OWN_ID,
  "sendArtifactComments.sessionId": OWN_ID,
  "sendArtifactComments.path":
    "a chat-relative page ref, resolved inside that chat's folder; the code surface never gets this method",
  "sendArtifactComments.pinIds": OWN_ID,
  "sendArtifactComments.clientMessageId": OWN_ID,
  "attach.path": FORBIDDEN,
  "attach.data": INLINE_DATA,
  "attach.filename": INLINE_DATA,
  "detach.id": OWN_ID,
  "browserPaneNavigate.url":
    "web pages only: the pane refuses files and paths and applies the agent's network guard to a remote caller",
  "browserPaneNavigate.action":
    "a navigation verb; proceedUnsafe is the owner's answer to the certificate warning the pane shows",
  "browserPaneNavigate.tabId": OWN_ID,
  "browserPaneDevOrigins.url":
    "an address the client already shows; only compared with dev origins, never opened",
  "browserPaneDevtools.tabId": OWN_ID,
  "browserPaneDevtools.cursor": "the log cursor this runtime handed out; no location",
  "browserPaneDevtools.limit": FLAG,
  "browserPaneInput.event": "a touch or key event for the page",
  "browserPaneDrive.action": FLAG,
  "browserPaneResize.width": FLAG,
  "browserPaneResize.height": FLAG,
  "browserPaneResize.deviceScaleFactor": FLAG,
  "browserPanePrompt.id": OWN_ID,
  "browserPanePrompt.accept": FLAG,
  "browserPanePrompt.value": TEXT,
  "browserPanePrompt.index": FLAG,
  "browserPanePrompt.files": FORBIDDEN,
  "addAllowedCommands.prefixes":
    "command prefixes; assertCompanionRememberAllowed accepts only those a parked ask offers",
  "addAllowedCommands.scope": "project or every project; without it, the project of the parked ask",
  "addAllowedCommands.toolCallId": OWN_ID,
  "addAllowedCommands.workspaceRoot": FORBIDDEN,
  "allowMcpTools.toolNames":
    "tool names; assertCompanionRememberAllowed accepts only the tool a parked ask is on",
  "setModel.model": "a model id",
  "setModel.provider": "a provider id",
  "setChatThinkingMode.mode": "a mode name",
  "setChatThinkingMode.designModel": "a model id",
  "setChatThinkingMode.provider": "a provider id",
  "getThinkingVariants.modelId": "a model id",
  "getThinkingVariants.provider": "a provider id",
  "getSettings.workspaceRoot":
    "resolved only to a managed chat project (managedChatProjectRoot); the result is the same projection as without it",
  "refreshWorkspaceSummary.workspaceRoot":
    "resolved only to a managed chat project or the shared space (namedProjectRoot); it narrows which project's summary rebuilds",
  "listComposerCommands.pages": "a flag: also list the commands that open a page",
  "listMcpServers.workspaceRoot":
    "resolved only to a managed chat project (managedChatProjectRoot); the result is projected to display fields",
  "getSettings.scope": "an enum: the app's values or the project's",
  "listMcpServers.scope": "an enum: the app's servers or the project's view",
  "listAgents.projectId": OWN_ID,
  "listAgents.allProjects": FORBIDDEN,
  "listAgents.locale": "a locale tag",
  "listAgentInbox.projectId": OWN_ID,
  "listAgentInbox.filter": "an enum",
  "listAgentInbox.limit": FLAG,
  "runAgent.name": OWN_ID,
  "runAgent.projectId": OWN_ID,
  "runAgent.extraText": TEXT,
  "runAgent.test": FORBIDDEN,
  "runAgent.dryRun": FORBIDDEN,
  "runAgent.external": FORBIDDEN,
  "runAgent.definition": FORBIDDEN,
  "runAgent.scope": FORBIDDEN,
  "runAgent.attachments": FORBIDDEN,
  "runAgent.fromSessionId": FORBIDDEN,
  "setAgentPaused.name": OWN_ID,
  "setAgentPaused.scope": "an enum",
  "setAgentPaused.projectId": OWN_ID,
  "setAgentPaused.paused": FLAG,
  "setAgentsPaused.paused": FLAG,
  "speechStatus.locale": "a UI language tag; picks the language of the terms text",
  "speechAcceptTerms.version": FLAG,
  "speechSetPreferences.voiceId":
    "a catalog voice id or null; the runtime falls back to the default for an unknown one",
  "speechSetPreferences.speed": "a number; clamped to the synthesizer's range",
  "speechCancel.streamId": OWN_ID,
  "speechSynthesize.text": TEXT,
  "speechSynthesize.messageId": OWN_ID,
  "speechSynthesize.lang": "a language tag of the text",
  "speechSynthesize.voiceId":
    "a catalog voice id; the runtime falls back to the default for an unknown one",
  "speechSynthesize.output": "an enum; the phone is held to `text` (it speaks on-device)",
  "talkStart.locale": "a language tag the reply is spoken in",
  "talkStart.output": "an enum; the phone is held to `text` (it speaks on-device)",
  "talkSubmit.text": TEXT,
  "talkSubmit.clientMessageId": OWN_ID,
  "talkSubmit.locale": "a language tag the reply is spoken in",
  "talkPlayback.chunkId": "the id of a chunk this runtime streamed to this chat"
};

const shapeOf = (method: string): Record<string, unknown> | null =>
  (IPC_PARAM_SHAPES as Record<string, Record<string, unknown> | null>)[method] ?? null;

function declaredParams(): string[] {
  const found: string[] = [];
  for (const method of IPC_COMPANION_METHODS) {
    for (const key of Object.keys(shapeOf(method) ?? {})) {
      found.push(`${method}.${key.replace(/\?$/, "")}`);
    }
  }
  return found.sort();
}

describe("companion params", () => {
  it("every param of an allowed method has a reviewed tier decision, and none is stale", () => {
    expect(declaredParams()).toEqual(Object.keys(PARAM_DECISIONS).sort());
  });

  it("a method whose result is scrubbed of Mac folders is one a companion may call", () => {
    for (const method of IPC_COMPANION_SCRUBBED_METHODS) {
      expect(IPC_COMPANION_METHODS.has(method), method).toBe(true);
    }
  });

  it("every allowed method has a param shape entry (null = reads no params)", () => {
    for (const method of IPC_COMPANION_METHODS) {
      expect(method in IPC_PARAM_SHAPES, method).toBe(true);
    }
  });

  it("a param decided as forbidden is refused for the companion tier", () => {
    for (const [id, decision] of Object.entries(PARAM_DECISIONS)) {
      if (decision !== FORBIDDEN) continue;
      const [method = "", param = ""] = id.split(".");
      const value = ["readOnlyPaths", "memoryLinks", "files", "images", "documents"].includes(param)
        ? ["/Users/ada/secret"]
        : param === "dryRun" || param === "test" || param === "external"
          ? true
          : "/Users/ada/secret";
      expect(
        () => assertIpcMethodAuthorized(method, "companion", { [param]: value }),
        id
      ).toThrow();
    }
  });
});

/**
 * IPC method names the iPhone app writes as string literals. `CompanionSessionScope.swift`
 * mirrors the session-scoped contract, desktop-only methods included, so it is not a call site.
 */
function iosCalledMethods(): string[] {
  const root = fileURLToPath(new URL("../../../ios-gui/", import.meta.url));
  const called = new Set<string>();
  for (const folder of ["MokunCompanion", "MokunShare"]) {
    for (const name of readdirSync(`${root}${folder}`, { recursive: true, encoding: "utf8" })) {
      if (!name.endsWith(".swift") || name.endsWith("CompanionSessionScope.swift")) continue;
      const code = readFileSync(`${root}${folder}/${name}`, "utf8").replace(/^\s*\/\/.*$/gm, "");
      for (const [, literal = ""] of code.matchAll(/"([a-z][A-Za-z]*)"/g)) {
        if (Object.hasOwn(IPC_PARAM_SHAPES, literal)) called.add(literal);
      }
    }
  }
  return [...called].sort();
}

describe("companion methods the iPhone app calls", () => {
  it("are all on the allowlist of a surface", () => {
    const called = iosCalledMethods();
    expect(called).toEqual(expect.arrayContaining(["sendMessage", "readWorkspaceFile"]));
    const allowed = new Set([...companionMethodsFor("chat"), ...companionMethodsFor("code")]);
    expect(called.filter((method) => !allowed.has(method))).toEqual([]);
  });
});

describe("companion read-back projection", () => {
  const SECRET = "canary-secret-value";
  const HOME_PATH = "/Users/ada/private/canary";
  const serialized = (value: unknown): string => JSON.stringify(value);

  it("drops env, headers, commands, urls and paths from listMcpServers", () => {
    const projected = projectIpcResultForTier("listMcpServers", "companion", {
      servers: [
        {
          name: "files",
          transport: "stdio",
          enabled: true,
          scope: "project",
          offInApp: true,
          command: HOME_PATH,
          args: [HOME_PATH],
          cwd: HOME_PATH,
          url: `https://host.invalid/${SECRET}`,
          env: { API_KEY: SECRET },
          headers: { Authorization: `Bearer ${SECRET}` },
          tools: [{ name: "read", description: HOME_PATH, enabled: true }],
          connected: true
        }
      ]
    });
    expect(serialized(projected)).not.toMatch(/canary|offInApp/);
    expect(projected).toMatchObject({
      servers: [{ name: "files", enabled: true, connected: true, tools: [{ name: "read" }] }]
    });
  });

  it("keeps the code of an occurrence that did not run but not the folder it names", () => {
    const row = {
      name: "a",
      didNotRun: { code: "folder_missing", subject: HOME_PATH, at: 5 },
      pending: [
        {
          kind: "folder",
          dueSince: "x",
          attempts: 1,
          nextAttemptAt: "y",
          reason: `folder_missing:${HOME_PATH}`
        }
      ]
    };
    for (const [method, result] of [
      ["listAgents", { success: true, agents: [row] }],
      ["getAgentsStatus", { agents: [row] }]
    ] as const) {
      const projected = projectIpcResultForTier(method, "companion", result);
      expect(serialized(projected)).not.toMatch(/canary/);
      expect(serialized(projected)).toContain("folder_missing");
    }
  });

  it("drops provider keys from getSettings", () => {
    const projected = projectIpcResultForTier("getSettings", "companion", {
      anthropicApiKey: SECRET,
      braveApiKey: SECRET
    });
    expect(serialized(projected)).not.toContain(SECRET);
  });

  it("drops grants, scripts and paths from listAgents", () => {
    const projected = projectIpcResultForTier("listAgents", "companion", {
      agents: [{ name: "a", script: HOME_PATH, path: HOME_PATH, grants: [{ rule: HOME_PATH }] }],
      diagnostics: [{ path: HOME_PATH, source: "user", message: HOME_PATH }]
    });
    expect(serialized(projected)).not.toContain(HOME_PATH);
  });

  it("drops the absolute page path from a design listing and keeps the ref", () => {
    const projected = projectIpcResultForTier("listChatArtifactPreviews", "companion", {
      success: true,
      units: [
        {
          sessionId: "s1",
          unit: "artifacts/landing",
          pages: [
            { ref: "artifacts/landing/index.html", absolutePath: HOME_PATH, title: "Landing" }
          ]
        }
      ]
    });
    expect(serialized(projected)).not.toMatch(/canary/);
    expect(projected).toMatchObject({
      units: [{ pages: [{ ref: "artifacts/landing/index.html", title: "Landing" }] }]
    });
  });

  it("drops Mac paths, grants and pending briefs from getChatProject", () => {
    const projected = projectIpcResultForTier("getChatProject", "companion", {
      project: {
        id: "p1",
        name: "Notes",
        instructions: "be brief",
        pinned: true,
        memoryLinks: [HOME_PATH],
        readOnlyPaths: [{ path: HOME_PATH }],
        documents: [{ originalPath: HOME_PATH, storedPath: HOME_PATH }],
        rootPath: HOME_PATH,
        pendingBriefFiles: [HOME_PATH]
      }
    });
    expect(serialized(projected)).not.toMatch(/canary/);
    expect(projected).toEqual({
      project: { id: "p1", name: "Notes", instructions: "be brief", pinned: true }
    });
    expect(projectIpcResultForTier("getChatProject", "companion", { project: null })).toEqual({
      project: null
    });
  });

  it("drops record and design-folder paths from listProjects but keeps the catalog rows", () => {
    const projected = projectIpcResultForTier("listProjects", "companion", {
      projects: [{ id: "p1", name: "Notes", workspaceRoot: "/cfg/Chat Projects/Projects/p1" }],
      designFolders: [{ id: "f1", name: "Look", rootPath: HOME_PATH, readOnlyPathCount: 1 }],
      records: [{ id: "p1", name: "Notes", memoryLinks: [HOME_PATH], readOnlyPaths: [HOME_PATH] }]
    });
    expect(serialized(projected)).not.toMatch(/canary/);
    expect(projected).toMatchObject({
      projects: [{ id: "p1", workspaceRoot: "/cfg/Chat Projects/Projects/p1" }],
      designFolders: [{ id: "f1", name: "Look" }],
      records: [{ id: "p1", name: "Notes" }]
    });
  });

  it("keeps only address, port and start of a launchpad server and drops the scripts", () => {
    const result = {
      success: true,
      servers: [
        {
          url: "http://localhost:5173",
          port: 5173,
          startedAt: 7,
          taskId: "t1",
          command: `node serve.js --key ${SECRET}`
        }
      ],
      scripts: [{ name: "dev", command: "npm run dev", script: SECRET }],
      recent: [{ url: "https://a.test/", title: "A", at: 1 }]
    };
    const projected = projectIpcResultForTier("browserPaneLaunchpad", "companion", result);
    expect(projected).toEqual({
      success: true,
      servers: [{ url: "http://localhost:5173", port: 5173, startedAt: 7 }],
      recent: result.recent
    });
    expect(JSON.stringify(projected)).not.toContain(SECRET);
  });

  it("keeps only the counts and the cursor of the DevTools log for the phone", () => {
    const result = {
      success: true,
      tabId: "tab-1",
      cursor: "tab-1.4",
      console: {
        rows: [{ seq: 1, text: `token ${SECRET}` }],
        counts: { error: 1, warning: 0, info: 0, debug: 0, total: 1 },
        omitted: 0
      },
      network: {
        rows: [{ seq: 2, url: `https://a.test/?q=${SECRET}` }],
        counts: { total: 1, failed: 0, pending: 0 },
        omitted: 0
      }
    };
    const projected = projectIpcResultForTier("browserPaneDevtools", "companion", result);
    expect(projected).toEqual({
      success: true,
      tabId: "tab-1",
      cursor: "tab-1.4",
      console: { counts: result.console.counts },
      network: { counts: result.network.counts }
    });
    expect(JSON.stringify(projected)).not.toContain(SECRET);
  });

  it("leaves the Mac's own client the full result", () => {
    const result = { servers: [{ name: "x", env: { K: SECRET } }] };
    expect(projectIpcResultForTier("listMcpServers", "local", result)).toBe(result);
  });
});

/**
 * Every allowed method whose result can carry a path-like field, projected in
 * `projectIpcResultForTier`; the others return records the phone may read whole.
 */
const PROJECTED_RESULTS: readonly string[] = [
  "getSettings",
  "listMcpServers",
  "listAgents",
  "listAgentInbox",
  "getAgentsStatus",
  "getChatProject",
  "listProjects",
  "searchEverything",
  "listProjectArtifacts",
  "listChatArtifactPreviews",
  "browserPaneLaunchpad",
  "browserPaneDevtools"
];

/** Allowed methods whose results were reviewed as free of Mac paths and secrets. */
const UNPROJECTED_RESULTS: readonly string[] = [
  "listSessions",
  "createSession",
  "switchSession",
  "renameSession",
  "deleteSession",
  "setSessionArchived",
  "setSessionPinned",
  "deleteProject",
  "createChatProject",
  "updateChatProject",
  "markChatProjectViewed",
  "listCodeProjects",
  "wakeCodeProject",
  "revokeOwnDevice",
  "addAllowedCommands",
  "allowMcpTools",
  "peekSession",
  "loadSession",
  "fetchTurnDetails",
  "fetchMessageDetails",
  "fetchSubAgentChat",
  "fetchOlderMessages",
  "exportSession",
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
  "resolvePermission",
  "resolveUserInput",
  "chooseInlineWidgetReply",
  "updateEmailDraft",
  "getDesignPageThumbnail",
  "listArtifactComments",
  "updateArtifactComments",
  "sendArtifactComments",
  "attach",
  "detach",
  "browserPaneNavigate",
  "browserPaneInput",
  "browserPaneDrive",
  "browserPaneDevOrigins",
  "browserPaneResize",
  "browserPanePrompt",
  "setModel",
  "setChatThinkingMode",
  "getThinkingVariants",
  "listComposerCommands",
  "runAgent",
  "setAgentPaused",
  "setAgentsPaused",
  "speechStatus",
  "speechAcceptTerms",
  "speechSetPreferences",
  "speechSynthesize",
  "speechCancel",
  "talkStart",
  "talkStop",
  "talkSubmit",
  "talkPlayback",
  "talkInterrupt"
];

describe("companion results", () => {
  it("every allowed method is classified as projected or reviewed-unprojected, once", () => {
    const all = [...PROJECTED_RESULTS, ...UNPROJECTED_RESULTS];
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual([...IPC_COMPANION_METHODS].sort());
  });
});

/** The `pathname` literals `IpcServer.route` compares, read from its AST. */
function servedRoutes(): string[] {
  const file = fileURLToPath(new URL("./ipc-server.ts", import.meta.url));
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const routes = new Set<string>();
  const constants: Readonly<Record<string, string>> = {
    BROWSER_PANE_FRAME_PATH,
    DIAGNOSTICS_EXPORT_PATH
  };
  const literalOf = (node: ts.Node): string | undefined => {
    if (ts.isStringLiteralLike(node)) return node.text;
    if (!ts.isIdentifier(node)) return undefined;
    // A path constant missing here would hide its route from the list.
    const path = constants[node.text];
    if (path === undefined) throw new Error(`unknown route constant ${node.text}`);
    return path;
  };
  const isPathname = (node: ts.Node): boolean => ts.isIdentifier(node) && node.text === "pathname";
  const visit = (node: ts.Node): void => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      isPathname(node.left)
    ) {
      const text = literalOf(node.right);
      if (text?.startsWith("/")) routes.add(text);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "startsWith" &&
      isPathname(node.expression.expression)
    ) {
      const text = node.arguments[0] ? literalOf(node.arguments[0]) : undefined;
      if (text) routes.add(text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...routes].sort();
}

describe("companion HTTP routes", () => {
  it("every route IpcServer serves has a tier decision, and none is stale", () => {
    expect(servedRoutes()).toEqual(Object.keys(IPC_HTTP_ROUTE_TIER_DECISIONS).sort());
  });
});
