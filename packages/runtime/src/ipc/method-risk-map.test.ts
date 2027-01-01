import { describe, expect, it } from "vitest";

import {
  IPC_COMPANION_METHODS,
  companionMethodsFor,
  assertIpcMethodAuthorized
} from "./method-risk-map.js";
import { redactReasonForCompanion } from "./companion-error-text.js";
import { projectIpcResultForTier } from "./companion-projection.js";
import * as protocol from "./protocol.js";
import { IpcRequestError } from "./ipc-request-error.js";

/** Every method name the protocol registers, across all processor method sets. */
function registeredMethods(): Set<string> {
  const names = new Set<string>();
  for (const [key, value] of Object.entries(protocol)) {
    if (/^IPC_.*_METHODS$/.test(key) && value instanceof Set) {
      for (const name of value) names.add(String(name));
    }
  }
  return names;
}

describe("assertIpcMethodAuthorized", () => {
  it("allows any method for local clients", () => {
    expect(() => assertIpcMethodAuthorized("startInspectorShellTask", "local")).not.toThrow();
  });

  it("denies high-risk methods for companion clients", () => {
    for (const method of [
      "startInspectorShellTask",
      "readInspectorShellTask",
      "writeInspectorShellTask",
      "resizeInspectorShellTask",
      "killInspectorShellTask",
      "listInspectorShellTasks"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).toThrow(
        /not allowed for companion/
      );
    }
    expect(() =>
      assertIpcMethodAuthorized("createSession", "companion", { workspaceRoot: "/x" })
    ).toThrow(/may not set workspaceRoot/);
    expect(() =>
      assertIpcMethodAuthorized("createSession", "companion", {
        chatProjectId: "p1",
        incognito: false
      })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodAuthorized("createSession", "companion", { useWorktree: true })
    ).toThrow(/may not set useWorktree/);
    expect(() => assertIpcMethodAuthorized("forkSession", "companion")).toThrow(
      /not allowed for companion/
    );
    expect(() => assertIpcMethodAuthorized("exportMokunBackup", "companion")).toThrow(
      /not allowed for companion/
    );
    expect(() => assertIpcMethodAuthorized("importMokunBackup", "companion")).toThrow(
      /not allowed for companion/
    );
    for (const method of [
      "exportSetupBundle",
      "importSetupBundle",
      "installClaudePlugin",
      "uninstallMokunPlugin",
      "setMokunPluginHooks",
      "addClaudeMarketplace",
      "removeClaudeMarketplace"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).toThrow(
        /not allowed for companion/
      );
    }
    expect(() => assertIpcMethodAuthorized("exportSession", "companion")).not.toThrow();
    expect(() => assertIpcMethodAuthorized("listSessions", "companion")).not.toThrow();
  });

  it("lets a companion search everything and reads back no absolute file path", () => {
    expect(() => assertIpcMethodAuthorized("searchEverything", "companion", {})).not.toThrow();
    const projected = projectIpcResultForTier("searchEverything", "companion", {
      query: "plan",
      chats: [{ kind: "chat", id: "s1", title: "Plan" }],
      projects: [],
      artifacts: [
        {
          kind: "artifact",
          id: "/Users/ada/Chats/p1/plan.md",
          title: "plan.md",
          path: "plan.md",
          area: "library",
          absolutePath: "/Users/ada/Chats/p1/plan.md"
        }
      ]
    }) as { chats: unknown[]; artifacts: Array<Record<string, unknown>> };
    expect(JSON.stringify(projected)).not.toMatch(/Users/);
    expect(projected.artifacts[0]).toMatchObject({ id: "plan.md", path: "plan.md" });
    expect(projected.chats).toHaveLength(1);
  });

  it("lets the phone list the Library on the chat surface and reads back no Mac path", () => {
    expect(() =>
      assertIpcMethodAuthorized("listProjectArtifacts", "companion", { scope: "all" })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodAuthorized("listProjectArtifacts", "companion", {}, "code")
    ).toThrow(/not allowed/);
    const projected = projectIpcResultForTier("listProjectArtifacts", "companion", {
      success: true,
      scope: "all",
      projects: [{ id: "p1", name: "Atlas", libraryRoot: "/Users/ada/Chats/p1/library" }],
      entries: [
        {
          path: "library/plan/plan.md",
          area: "library",
          absolutePath: "/Users/ada/Chats/p1/library/plan/plan.md",
          size: 12,
          modifiedAt: 1,
          projectId: "p1",
          sessionId: "s1",
          sessionTitle: "Trip plan",
          inContext: true,
          origin: { kind: "chat", sessionId: "s1" },
          lineage: { source: { kind: "workspace", path: "/Users/ada/site", ref: "index.html" } }
        }
      ]
    }) as { projects: unknown[]; entries: Array<Record<string, unknown>> };
    expect(JSON.stringify(projected)).not.toMatch(/Users/);
    expect(projected.projects).toEqual([{ id: "p1", name: "Atlas" }]);
    expect(projected.entries[0]).toMatchObject({
      path: "library/plan/plan.md",
      sessionTitle: "Trip plan",
      inContext: true
    });
  });

  it("lets a companion view and drive the browser pane but not trust a certificate or reach its cookies", () => {
    for (const method of [
      "browserPaneNavigate",
      "browserPaneInput",
      "browserPaneDrive",
      "browserPaneDevOrigins",
      "browserPaneResize",
      "browserPanePrompt"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {})).not.toThrow();
    }
    // A paired phone is its owner's device: it answers the certificate warning as the Mac does.
    expect(() =>
      assertIpcMethodAuthorized("browserPaneNavigate", "companion", { action: "proceedUnsafe" })
    ).not.toThrow();
    for (const method of ["browserPaneCookies", "browserPanePick", "browserPaneRunWorkflow"]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).toThrow(
        /not allowed for companion/
      );
    }
  });

  it("keeps settings writes that could grant this Mac's tools or redirect chats local-only", () => {
    // updateSettings carries allowedCommands, shellAutoApprove, shellOsSandboxMode,
    // shellSandboxFullNetwork and providerUrl — any of them disarms a guard.
    for (const method of [
      "updateSettings",
      "patchSettings",
      "resetSettings",
      "listStandingGrants",
      "revokeStandingGrants",
      "listProjectOverrides",
      "addPermissionRule",
      "setupOsSandbox"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).toThrow(
        /not allowed for companion/
      );
      expect(() => assertIpcMethodAuthorized(method, "local")).not.toThrow();
    }
    // The settings the iOS companion does change go through narrow methods.
    for (const method of [
      "getSettings",
      "setModel",
      "setChatThinkingMode",
      "getThinkingVariants"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).not.toThrow();
    }
  });

  it("allows companion attachment bytes but never a Mac-local path", () => {
    expect(() =>
      assertIpcMethodAuthorized("attach", "companion", {
        data: "YQ==",
        filename: "note.txt"
      })
    ).not.toThrow();
    expect(() =>
      assertIpcMethodAuthorized("attach", "companion", { path: "/Users/me/private.txt" })
    ).toThrow(/may not reference a Mac path/);
    expect(() =>
      assertIpcMethodAuthorized("attach", "companion", {
        path: "/Users/me/private.png",
        data: "aW1hZ2U="
      })
    ).toThrow(/may not reference a Mac path/);
  });

  it("refuses with a 403 request error, not a handler fault", () => {
    try {
      assertIpcMethodAuthorized("updateMcpServer", "companion");
      throw new Error("expected a refusal");
    } catch (error) {
      expect(error).toBeInstanceOf(IpcRequestError);
      expect((error as IpcRequestError).status).toBe(403);
    }
  });

  it("is an allowlist: a method the phone was not given is refused, listed or not", () => {
    expect(() => assertIpcMethodAuthorized("someFutureMethod", "companion")).toThrow(
      /not allowed for companion/
    );
    // Reach into this Mac's processes, paths, servers and consent.
    for (const method of [
      "updateMcpServer",
      "removeMcpServer",
      "toggleMcpServer",
      "setChatWorkingFolder",
      "attachChatProjectReadOnlyPath",
      "setChatProjectWorkingFolder",
      "addChatProjectLibraryFile",
      "attachChatProjectDocument",
      "attachDesignFolderReadOnlyPath",
      "openRepoInDesign",
      "setDesignPageBoardHidden",
      "showHiddenDesignPages",
      "writeWorkspaceFile",
      "readWorkspaceFile",
      "listWorkspaceFiles",
      "workspaceFileOperation",
      "workingFolderStatus",
      "exportSkill",
      "installLspServer",
      "discardWorkspaceGitFile",
      "discardWorkspaceGitHunk",
      "loadGitCommitFiles",
      "loadGitCommitHunks",
      "draftGitCommitMessage",
      "commitGitFiles",
      "loadGitHistory",
      "loadGitHistoryCommit",
      "revertGitCommit",
      "runGitStripAction",
      "setPullRequestCare",
      "clearMemories",
      "deleteMemory",
      "clearProjectKnowledgeIndex",
      "getFolderIndexPlan",
      "setFolderIndexPaused",
      "testConnection"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion")).toThrow(
        /not allowed for companion/
      );
    }
  });

  it("classifies every registered method: the allowlist names only methods that exist", () => {
    const registered = registeredMethods();
    expect(registered.size).toBeGreaterThan(150);
    const unknown = [...IPC_COMPANION_METHODS].filter((method) => !registered.has(method));
    expect(unknown).toEqual([]);
    // Everything registered but not on the allowlist is refused to a companion.
    const refused = [...registered].filter((method) => !IPC_COMPANION_METHODS.has(method));
    for (const method of refused) {
      expect(() => assertIpcMethodAuthorized(method, "companion", { data: "x" })).toThrow();
    }
  });

  it("lets the phone read designs and comment on them but not edit, export or board them", () => {
    for (const method of [
      "listChatArtifactPreviews",
      "getDesignPageThumbnail",
      "listArtifactComments",
      "updateArtifactComments",
      "sendArtifactComments"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {}), method).not.toThrow();
      expect(() => assertIpcMethodAuthorized(method, "companion", {}, "code"), method).toThrow(
        /not allowed/
      );
    }
    for (const method of ["editDesignPage", "requestDesignAction", "getDesignBoard"]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {}), method).toThrow(
        /not allowed/
      );
    }
  });

  it("lets the phone read and run agents but not write definitions or standing grants", () => {
    for (const method of [
      "listAgents",
      "listAgentInbox",
      "getAgentsStatus",
      "runAgent",
      "setAgentPaused",
      "setAgentsPaused"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {}), method).not.toThrow();
    }
    for (const method of [
      "saveAgent",
      "deleteAgent",
      "addAgentGrant",
      "trustAgentDefinition",
      "listAgentRuns",
      "checkAgent"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {}), method).toThrow(
        /not allowed for companion/
      );
    }
  });

  it("strips definition file paths from the agent roster a phone reads", () => {
    const result = {
      success: true,
      agents: [{ name: "daily", path: "/Users/me/.mokun/agents/daily.md" }]
    };
    expect(projectIpcResultForTier("listAgents", "companion", result)).toEqual({
      success: true,
      agents: [{ name: "daily" }]
    });
    expect(projectIpcResultForTier("listAgents", "local", result)).toBe(result);
  });

  it("hides scripts, rules, folder paths and planned calls from a phone", () => {
    const [agent] = (
      projectIpcResultForTier("listAgents", "companion", {
        success: true,
        agents: [
          {
            name: "daily",
            script: "rm -rf ~/x",
            prompt: "Summarise /Users/me/secret",
            tools: ["Read", "Bash"],
            grants: ["Read(//Users/me/secret/**)"],
            grantLabels: [{ rule: "Read(//Users/me/secret/**)", label: "Read secret" }],
            grantLastUsedAt: { "Read(//Users/me/secret/**)": 1 },
            grantSuggestions: [{ rule: "Read(//Users/me/a/**)" }],
            triggers: [
              { kind: "folder", path: "/Users/me/in", pattern: "*.pdf", summary: "Folder in" },
              { kind: "schedule", every: "day", summary: "Daily" }
            ],
            diagnostics: [
              { code: "folder_missing", subject: "/Users/me/in" },
              { code: "mcp_not_connected", subject: "linear" }
            ]
          }
        ]
      }) as { agents: Array<Record<string, unknown>> }
    ).agents;
    expect(JSON.stringify(agent)).not.toMatch(/Users|rm -rf/);
    expect(agent!.grantLabels).toEqual([{ rule: "", label: "Read files" }]);
    expect(agent!.triggers).toEqual([
      { kind: "folder", summary: "Folder in" },
      { kind: "schedule", every: "day", summary: "Daily" }
    ]);
    expect(agent!.diagnostics).toContainEqual({ code: "mcp_not_connected", subject: "linear" });

    const inbox = projectIpcResultForTier("listAgentInbox", "companion", {
      success: true,
      runs: [
        {
          sessionId: "s1",
          dryRun: true,
          wouldDo: [{ rule: "Bash(rm /Users/me/x)" }],
          neededGrants: ["Edit(//Users/me/**)"],
          usedGrants: ["Read(//Users/me/**)"],
          problems: [{ code: "script_not_granted", subject: "rm /Users/me/x" }]
        }
      ]
    });
    expect(JSON.stringify(inbox)).not.toMatch(/Users/);

    const status = projectIpcResultForTier("getAgentsStatus", "companion", {
      workspace: "/Users/me/proj",
      waiting: [{ agent: "a", rememberRule: "Read(//Users/me/**)" }],
      agents: [
        { name: "a", diagnostics: [{ code: "folder_unreadable", subject: "/Users/me/in" }] }
      ],
      triggerDiagnostics: [{ agent: "a", message: "/Users/me/in is missing" }]
    });
    expect(JSON.stringify(status)).not.toMatch(/Users/);
  });

  it("words grants and asks for a phone without their arguments", () => {
    const rules = [
      "Bash(git push origin main)",
      "Edit(//Users/me/proj/**)",
      "Delete",
      "Grep(//Users/me/**)",
      "Write",
      "WebFetch(domain:example.com)",
      "mcp__notion"
    ];
    const [agent] = (
      projectIpcResultForTier("listAgents", "companion", {
        success: true,
        agents: [
          {
            name: "a",
            prompt: "p",
            tools: ["Read"],
            grantLabels: rules.map((rule) => ({ rule, label: `with ${rule}` }))
          }
        ]
      }) as { agents: Array<Record<string, unknown>> }
    ).agents;
    expect(agent).not.toHaveProperty("prompt");
    expect(agent).not.toHaveProperty("tools");
    expect((agent!.grantLabels as Array<{ label: string }>).map((g) => g.label)).toEqual([
      "Run a command",
      "Edit files",
      "Delete files",
      "Read files",
      "Edit files",
      "Open web pages",
      "Use Notion"
    ]);
    const german = projectIpcResultForTier(
      "listAgents",
      "companion",
      { success: true, agents: [{ grantLabels: [{ rule: "Bash(ls)", label: "x" }] }] },
      "de"
    ) as { agents: Array<{ grantLabels: Array<{ label: string }> }> };
    expect(german.agents[0]!.grantLabels[0]!.label).toBe("Befehl ausführen");
  });

  it("keeps a dry run's question for the phone without the call's arguments", () => {
    const status = projectIpcResultForTier("getAgentsStatus", "companion", {
      waiting: [
        {
          agent: "a",
          askId: "c1",
          toolName: "mcp_notes_create_page",
          toolLabel: "Notes: Create page",
          dryRun: { hint: "destructive", argsSummary: "/Users/me/secret plan.md" }
        },
        { agent: "b", askId: "c2", toolName: "mcp_notes_list", dryRun: { argsSummary: "q" } }
      ]
    }) as { waiting: Array<Record<string, unknown>> };
    expect(status.waiting.map((entry) => entry.dryRun)).toEqual([{ hint: "destructive" }, {}]);
    expect(JSON.stringify(status)).not.toMatch(/Users|secret|"q"/);
  });

  it("redacts paths and commands from a waiting ask and an inbox reason", () => {
    const status = projectIpcResultForTier("getAgentsStatus", "companion", {
      waiting: [
        {
          agent: "a",
          toolName: "shell_exec",
          toolLabel: "running: rm -rf /Users/me/x",
          reason: 'Command `rm -rf /Users/me/x` writes to C:\\Users\\me\\x and ~/notes and "a b"',
          rememberRule: "Bash(rm:*)",
          rememberPathPrefix: "/Users/me"
        }
      ]
    }) as { waiting: Array<Record<string, unknown>> };
    const [entry] = status.waiting;
    expect(entry!.toolLabel).toBe("Run a command");
    expect(JSON.stringify(entry)).not.toMatch(/Users|rm -rf|notes|a b|remember/);
    expect(String(entry!.reason)).toContain("writes to");
    const inbox = projectIpcResultForTier("listAgentInbox", "companion", {
      runs: [
        {
          sessionId: "s",
          reason: "Folder /Users/me/in is gone, see `ls /tmp`",
          deliveryError: "cannot write /Users/me/out.md",
          problems: [{ code: "folder_missing", subject: "/Users/me/in" }]
        }
      ]
    }) as { runs: Array<Record<string, unknown>> };
    // Codes only: no free text, no delivery error.
    expect(inbox.runs[0]).toEqual({
      sessionId: "s",
      problems: [{ code: "folder_missing", subject: "" }],
      reasonCodes: ["folder_missing"]
    });
    const unplanned = projectIpcResultForTier("listAgentInbox", "companion", {
      runs: [
        { sessionId: "a", status: "skipped", reason: "missed:agent_busy" },
        { sessionId: "b", status: "skipped", reason: "Folder /Users/me/in is gone" },
        { sessionId: "c", status: "failed", reason: "timeout" }
      ]
    });
    // A skipped occurrence has a code as its reason; free text and a failure's error stay home.
    expect(unplanned).toEqual({
      runs: [
        { sessionId: "a", status: "skipped", reasonCodes: ["missed"] },
        { sessionId: "b", status: "skipped" },
        { sessionId: "c", status: "failed" }
      ]
    });
    const listed = projectIpcResultForTier("listAgents", "companion", {
      agents: [],
      diagnostics: [
        { path: "/Users/me/.mokun/agents/a.md", source: "project", message: "bad /Users/me" }
      ]
    }) as { diagnostics: unknown[] };
    expect(listed.diagnostics).toEqual([{ path: "", source: "project", message: "" }]);
    expect(redactReasonForCompanion("read/write and/or fine")).toBe("read/write and/or fine");
  });

  it("refuses a run option a phone must not claim", () => {
    expect(() => assertIpcMethodAuthorized("runAgent", "companion", { name: "a" })).not.toThrow();
    for (const key of ["external", "test", "dryRun", "fromSessionId", "attachments"]) {
      expect(
        () => assertIpcMethodAuthorized("runAgent", "companion", { name: "a", [key]: true }),
        key
      ).toThrow(/may not set/);
    }
    expect(() =>
      assertIpcMethodAuthorized("runAgent", "local", { name: "a", dryRun: true })
    ).not.toThrow();
  });

  it("keeps Mac paths out of the project updates a phone sends", () => {
    expect(() =>
      assertIpcMethodAuthorized("updateChatProject", "companion", { id: "p1", name: "Trip" })
    ).not.toThrow();
    for (const params of [
      { id: "p1", readOnlyPaths: [{ path: "/Users/me/private" }] },
      { id: "p1", documents: [{ path: "/Users/me/notes.txt" }] }
    ]) {
      expect(() => assertIpcMethodAuthorized("updateChatProject", "companion", params)).toThrow(
        /not allowed for companion/
      );
    }
  });
});

describe("code chats from the phone", () => {
  it("wakes a code project on the chat surface only", () => {
    expect(companionMethodsFor("chat").has("revokeOwnDevice")).toBe(true);
    expect(companionMethodsFor("code").has("revokeOwnDevice")).toBe(false);
    expect(companionMethodsFor("chat").has("wakeCodeProject")).toBe(true);
    expect(companionMethodsFor("code").has("wakeCodeProject")).toBe(false);
    expect(() =>
      assertIpcMethodAuthorized("wakeCodeProject", "companion", { projectId: "p" }, "code")
    ).toThrow(/not allowed for companion/);
  });

  it("starts a code chat by project id alone", () => {
    expect(() =>
      assertIpcMethodAuthorized(
        "createSession",
        "companion",
        { projectId: "0123456789abcdef" },
        "code"
      )
    ).not.toThrow();
    for (const params of [
      {},
      { projectId: "" },
      { projectId: "0123456789abcdef", workspaceRoot: "/Users/me/repo" },
      { projectId: "0123456789abcdef", useWorktree: true },
      { projectId: "0123456789abcdef", branchName: "x" },
      { projectId: "0123456789abcdef", background: true },
      { projectId: "0123456789abcdef", chatProjectId: "p1" },
      { workspaceRoot: "/Users/me/repo" }
    ]) {
      expect(() => assertIpcMethodAuthorized("createSession", "companion", params, "code")).toThrow(
        /not allowed for companion/
      );
    }
  });

  it("keeps the project id off the chat surface's createSession", () => {
    expect(() =>
      assertIpcMethodAuthorized("createSession", "companion", { projectId: "0123456789abcdef" })
    ).toThrow(/may not set projectId/);
    expect(() =>
      assertIpcMethodAuthorized("createSession", "companion", { chatProjectId: "p1" })
    ).not.toThrow();
  });
});

describe("companionMethodsFor", () => {
  it("serves the chat surface as the allowed set", () => {
    expect(companionMethodsFor("chat")).toBe(IPC_COMPANION_METHODS);
  });

  it("drops project records and the agent methods on the code surface, keeps the conversation", () => {
    const code = companionMethodsFor("code");
    for (const dropped of [
      "deleteProject",
      "createChatProject",
      "updateChatProject",
      "listProjects",
      "listCodeProjects",
      "wakeCodeProject",
      "revokeOwnDevice",
      "listAgents",
      "runAgent",
      "setAgentsPaused"
    ]) {
      expect(code.has(dropped), dropped).toBe(false);
      expect(IPC_COMPANION_METHODS.has(dropped) || dropped === "x", dropped).toBe(true);
    }
    for (const kept of [
      "sendMessage",
      "cancel",
      "steerComposerQueue",
      "updateComposerQueue",
      "clearComposerQueue",
      "resolvePermission",
      "resolvePlanApproval",
      "resolveUserInput",
      "setApprovalMode",
      "rewindTo",
      "revertCheckpointFile",
      "fetchTurnDetails",
      "peekSession",
      "setModel",
      "setChatThinkingMode",
      "attach",
      "addAllowedCommands",
      "allowMcpTools"
    ]) {
      expect(code.has(kept), kept).toBe(true);
    }
    const codeOnly = [...code].filter((method) => !IPC_COMPANION_METHODS.has(method));
    expect(codeOnly).toEqual(["readWorkspaceFile"]);
  });

  it("lets the phone read a code chat's repo files on the code surface only", () => {
    expect(() =>
      assertIpcMethodAuthorized("readWorkspaceFile", "companion", { path: "docs/a.md" }, "code")
    ).not.toThrow();
    expect(() =>
      assertIpcMethodAuthorized("readWorkspaceFile", "companion", { path: "docs/a.md" })
    ).toThrow(/not allowed for companion/);
    for (const method of [
      "listWorkspaceFiles",
      "searchWorkspaceFiles",
      "searchWorkspaceText",
      "writeWorkspaceFile",
      "workspaceFileOperation"
    ]) {
      expect(() => assertIpcMethodAuthorized(method, "companion", {}, "code"), method).toThrow(
        /not allowed for companion/
      );
    }
  });

  it("refuses a dropped method on the code surface only", () => {
    expect(() => assertIpcMethodAuthorized("listAgents", "companion", {}, "chat")).not.toThrow();
    expect(() => assertIpcMethodAuthorized("listAgents", "companion", {}, "code")).toThrow(
      /not allowed/
    );
    expect(() =>
      assertIpcMethodAuthorized("setApprovalMode", "companion", { mode: "full-auto" }, "code")
    ).not.toThrow();
  });
});
