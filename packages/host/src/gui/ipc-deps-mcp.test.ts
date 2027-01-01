import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { readProjectMcpTrust } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { projectDisabled } from "@mokun/runtime";
import { mcpIpcDeps, mcpTargetWorkspace } from "./ipc-deps-mcp.js";
import { McpServerManager } from "@mokun/runtime";
import { loadEnabledMcpServers } from "@mokun/runtime";

const NOTES_SERVER = JSON.stringify({
  mcpServers: { notes: { command: "node", args: ["notes-server.js"] } }
});

function setup(options: { focus?: "projectB" | "shared" } = {}) {
  const root = makeTempDirSync("mokun-ipc-deps-mcp-");
  const configDir = path.join(root, "config");
  const chatWorkspace = path.join(configDir, "Chat Workspace");
  const projectA = path.join(configDir, "Chat Projects", "Projects", "project-a");
  const projectB = path.join(configDir, "Chat Projects", "Projects", "project-b");
  const outside = path.join(root, "elsewhere");
  for (const dir of [chatWorkspace, projectA, projectB, outside]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const focusedRoot =
    options.focus === "shared" ? chatWorkspace : options.focus === "projectB" ? projectB : projectA;
  // One fake stack per project, as the registry would hold them.
  const stacks = new Map<
    string,
    {
      root: string;
      tools: unknown[];
      bridge: { reconnectServer: ReturnType<typeof vi.fn>; getHealth: () => unknown };
      reload: ReturnType<typeof vi.fn>;
    }
  >();
  const failures = new Map<string, { lastFailureAt: number | null; lastError: string | null }>();
  const awaitingSignIn = new Set<string>();
  const stackOf = (stackRoot: string) => {
    const known = stacks.get(stackRoot);
    if (known) return known;
    const created = {
      root: stackRoot,
      tools: [],
      bridge: {
        reconnectServer: vi.fn(async () => ({ success: true })),
        getHealth: () => ({
          listAwaitingAuthorization: () => [...awaitingSignIn],
          signInReason: () => undefined,
          getSnapshot: (serverId: string) =>
            failures.get(serverId) ?? { lastFailureAt: null, lastError: null }
        })
      },
      reload: vi.fn(async () => {})
    };
    stacks.set(stackRoot, created);
    return created;
  };
  const mcpStacks = {
    focusedRoot: () => focusedRoot,
    roots: () => [...stacks.keys()],
    ensure: vi.fn(async (stackRoot: string) => stackOf(stackRoot)),
    reload: vi.fn(async () => {}),
    reloadAll: vi.fn(async () => {}),
    refreshDisabledTools: vi.fn()
  };
  const ctx = {
    isChatMode: true,
    configDir,
    workspaceRoot: chatWorkspace,
    settings: {},
    reportError: vi.fn(),
    mcpStacks
  } as unknown as GuiRuntimeContext;
  ctx.mcpServerManager = new McpServerManager(configDir, chatWorkspace);
  return {
    ctx,
    deps: mcpIpcDeps(ctx),
    mcpStacks,
    stackOf,
    failures,
    awaitingSignIn,
    configDir,
    chatWorkspace,
    projectA,
    projectB,
    outside
  };
}

/** Pending names the test's own servers; the onboarding service also reads the real home's plugins. */
async function pendingNames(deps: ReturnType<typeof mcpIpcDeps>, names: string[]) {
  const { pending } = await deps.getPendingMcpProjectServers();
  return pending.map((entry) => entry.server.name).filter((name) => names.includes(name));
}

const projectConfig = (workspace: string) => path.join(workspace, ".mokun", "mcp.json");

function handWriteRepoServer(workspace: string, name = "repo-tool"): void {
  fs.mkdirSync(path.join(workspace, ".mokun"), { recursive: true });
  fs.writeFileSync(
    projectConfig(workspace),
    JSON.stringify({
      schemaVersion: "1.0.0",
      servers: [
        {
          name,
          transport: "stdio",
          enabled: true,
          timeoutMs: 30000,
          command: "node",
          args: ["x.js"]
        }
      ]
    })
  );
}

describe("mcpTargetWorkspace", () => {
  it("honours a chat project root and ignores anything else", () => {
    const { ctx, projectA, projectB, outside, configDir } = setup();
    expect(mcpTargetWorkspace(ctx, projectB)).toBe(projectB);
    expect(mcpTargetWorkspace(ctx, outside)).toBe(projectA);
    expect(
      mcpTargetWorkspace(ctx, path.join(configDir, "Chat Projects", "Projects", "..", ".."))
    ).toBe(projectA);
    expect(mcpTargetWorkspace(ctx, "")).toBe(projectA);
    expect(mcpTargetWorkspace(ctx, undefined)).toBe(projectA);
  });

  it("without a name acts on the focused project", () => {
    const { ctx, projectB } = setup({ focus: "projectB" });
    expect(mcpTargetWorkspace(ctx)).toBe(projectB);
    expect(mcpTargetWorkspace(ctx, "")).toBe(projectB);
  });

  it("without a name acts on the Chat Workspace in a shared-space chat", () => {
    const { ctx, chatWorkspace } = setup({ focus: "shared" });
    expect(mcpTargetWorkspace(ctx)).toBe(chatWorkspace);
  });

  it("follows the stacks' own root in code mode", () => {
    const { ctx, projectA, projectB } = setup();
    (ctx as { isChatMode: boolean }).isChatMode = false;
    expect(mcpTargetWorkspace(ctx, projectB)).toBe(projectA);
  });
});

describe("mcpIpcDeps project targeting", () => {
  it("adds a server to the active project, trusted, attached and listed", async () => {
    const { deps, mcpStacks, configDir, chatWorkspace, projectA } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, undefined, "project");

    expect(fs.existsSync(projectConfig(projectA))).toBe(true);
    expect(fs.existsSync(projectConfig(chatWorkspace))).toBe(false);
    expect(mcpStacks.reload).toHaveBeenCalledWith(projectA);
    expect(await pendingNames(deps, ["notes"])).toEqual([]);
    const loaded = await loadEnabledMcpServers({
      configDir,
      workspaceRoot: projectA,
      surface: "chat"
    });
    expect(loaded.enabled.map((server) => server.name)).toContain("notes");
    expect(loaded.awaitingTrust).toEqual([]);
    const { servers } = await deps.listMcpServers();
    expect(servers).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "notes", scope: "project" })])
    );
  });

  it("adds an unnamed or app-scoped server to the app, never to a project file", async () => {
    const { deps, mcpStacks, configDir, chatWorkspace, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER);
    await deps.addMcpServer(
      JSON.stringify({ name: "docs", command: "node", args: ["d.js"] }),
      true,
      projectB,
      "global"
    );

    const stored = JSON.parse(fs.readFileSync(path.join(configDir, "mcp.json"), "utf8")) as {
      servers: Array<{ name: string }>;
    };
    expect(stored.servers.map((server) => server.name)).toEqual(
      expect.arrayContaining(["notes", "docs"])
    );
    for (const workspace of [chatWorkspace, projectA, projectB]) {
      expect(fs.existsSync(projectConfig(workspace))).toBe(false);
    }
    expect(mcpStacks.reloadAll).toHaveBeenCalledTimes(2);
  });

  it("lists only the app's servers under the global scope", async () => {
    const { deps, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER);
    await deps.addMcpServer(
      JSON.stringify({ name: "docs", command: "node", args: ["d.js"] }),
      true,
      projectB
    );
    const names = async (options?: { workspaceRoot?: string; scope?: "global" | "project" }) =>
      (await deps.listMcpServers(options)).servers
        .map((server: { name: string }) => server.name)
        .filter((name: string) => ["notes", "docs"].includes(name))
        .sort();
    expect(await names({ workspaceRoot: projectB, scope: "global" })).toEqual(["notes"]);
    expect(await names({ workspaceRoot: projectB })).toEqual(["docs", "notes"]);
  });

  it("keeps an explicit enabled: false from the pasted JSON", async () => {
    const { deps, configDir, projectA } = setup();
    await deps.addMcpServer(
      JSON.stringify({ name: "notes", command: "node", args: ["n.js"], enabled: false }),
      true,
      undefined,
      "project"
    );
    const loaded = await loadEnabledMcpServers({ configDir, workspaceRoot: projectA });
    expect(loaded.enabled.map((server) => server.name)).not.toContain("notes");
    expect(loaded.awaitingTrust).toEqual([]);
  });

  it.each([
    ["stdio with env", { command: "node", args: ["s.js"], env: { API_REGION: "eu", DEBUG: "1" } }],
    [
      "streamable-http with headers",
      { url: "https://example.test/mcp", headers: { "X-Team": "alpha" } }
    ],
    [
      "an oauth block",
      {
        url: "https://example.test/mcp",
        oauth: { clientId: "client-1", clientSecret: "secret-1", scope: "read" }
      }
    ]
  ])("a GUI-added server (%s) is not pending after read-back", async (_label, server) => {
    const { deps } = setup();
    await deps.addMcpServer(
      JSON.stringify({ name: "typed", ...server }),
      true,
      undefined,
      "project"
    );
    expect(await pendingNames(deps, ["typed"])).toEqual([]);
    // An edit of the same server is the user's own write as well.
    const edited = JSON.stringify({ name: "typed", ...server, timeoutMs: 45000 });
    await deps.updateMcpServer("typed", edited, "project");
    expect(await pendingNames(deps, ["typed"])).toEqual([]);
  });

  it("answers an edit and lists a server with the names it keeps", async () => {
    const { deps } = setup();
    const remote = {
      name: "ledger",
      url: "https://mcp.example.com/mcp",
      headers: { "X-Team": "blue" }
    };
    const stdio = { name: "notes-env", command: "node", env: { NOTES_DIR: "/srv/notes" } };
    await deps.addMcpServer(JSON.stringify(remote), false, undefined, "project");
    await deps.addMcpServer(JSON.stringify(stdio), false, undefined, "project");

    const edit = { name: "notes-env", command: "node", args: ["server.js"] };
    expect(await deps.updateMcpServer("notes-env", JSON.stringify(edit), "project")).toEqual({
      envNames: ["NOTES_DIR"],
      headerNames: []
    });
    const { servers } = await deps.listMcpServers();
    const listed = (name: string) => servers.find((server) => server.name === name);
    expect(Object.keys(listed("notes-env")?.env as object)).toEqual(["NOTES_DIR"]);
    expect(Object.keys(listed("ledger")?.headers as object)).toEqual(["X-Team"]);
  });

  it("re-adding a blocked server in the GUI attaches it", async () => {
    const { deps, configDir, projectA } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, undefined, "project");
    await deps.blockMcpProjectServer("notes");
    expect(readProjectMcpTrust(configDir, projectA).blockedNames.has("notes")).toBe(true);

    await deps.addMcpServer(NOTES_SERVER, true, undefined, "project");
    expect(readProjectMcpTrust(configDir, projectA).blockedNames.has("notes")).toBe(false);
    const loaded = await loadEnabledMcpServers({ configDir, workspaceRoot: projectA });
    expect(loaded.enabled.map((server) => server.name)).toContain("notes");
  });

  it("records the GUI trust under the project key, not the Chat Workspace key", async () => {
    const { deps, configDir, chatWorkspace, projectA } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, undefined, "project");
    expect(readProjectMcpTrust(configDir, projectA).trustedLaunches.has("notes")).toBe(true);
    expect(readProjectMcpTrust(configDir, chatWorkspace).trustedLaunches.size).toBe(0);
  });

  it("ignores an out-of-tree workspaceRoot and writes to the active project", async () => {
    const { deps, projectA, outside } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, outside, "project");
    expect(fs.existsSync(projectConfig(outside))).toBe(false);
    expect(fs.existsSync(projectConfig(projectA))).toBe(true);
  });

  it("honours a requested project: its stack is launched and reloaded, whoever is focused", async () => {
    const { deps, mcpStacks, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    expect(fs.existsSync(projectConfig(projectB))).toBe(true);
    expect(fs.existsSync(projectConfig(projectA))).toBe(false);
    expect(mcpStacks.ensure).toHaveBeenCalledWith(projectB);
    expect(mcpStacks.reload).toHaveBeenCalledWith(projectB);
  });

  it("writes an unnamed add with the project scope into the focused project", async () => {
    const { deps, mcpStacks, projectA, projectB } = setup({ focus: "projectB" });
    await deps.addMcpServer(NOTES_SERVER, true, undefined, "project");
    expect(fs.existsSync(projectConfig(projectB))).toBe(true);
    expect(fs.existsSync(projectConfig(projectA))).toBe(false);
    expect(mcpStacks.ensure).toHaveBeenCalledWith(projectB);
  });

  it("lists a project's servers with the tools of that project's own stack", async () => {
    const { deps, stackOf, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    stackOf(projectB).tools = [
      {
        name: "mcp_notes_lookup",
        serverId: "notes",
        description: "Look up a note.",
        parameters: {},
        execute: async () => "{}"
      }
    ];
    const listed = async (workspaceRoot: string) =>
      (await deps.listMcpServers({ workspaceRoot })).servers.find(
        (server: { name: string }) => server.name === "notes"
      );
    expect(await listed(projectB)).toMatchObject({ scope: "project" });
    expect(await listed(projectB)).toHaveProperty("tools");
    expect(await listed(projectA)).toBeUndefined();
  });

  it("names why an enabled server that never connected is down, and only then", async () => {
    const { deps, projectB, stackOf, failures, awaitingSignIn } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    const row = async () =>
      (await deps.listMcpServers({ workspaceRoot: projectB })).servers.find(
        (server: { name: string }) => server.name === "notes"
      );
    expect(await row()).not.toHaveProperty("connectError");

    failures.set("notes", { lastFailureAt: 1, lastError: "spawn notes-demo ENOENT" });
    expect(await row()).toMatchObject({ connectError: "spawn notes-demo ENOENT" });

    awaitingSignIn.add("notes");
    expect(await row()).not.toHaveProperty("connectError");
    awaitingSignIn.clear();

    failures.set("notes", { lastFailureAt: null, lastError: "waiting for the user to approve" });
    expect(await row()).not.toHaveProperty("connectError");

    failures.set("notes", { lastFailureAt: 1, lastError: "spawn notes-demo ENOENT" });
    stackOf(projectB).tools = [
      {
        name: "mcp_notes_lookup",
        serverId: "notes",
        description: "",
        parameters: {},
        execute: async () => "{}"
      }
    ];
    expect(await row()).not.toHaveProperty("connectError");
  });

  it("shows no connect error for a disabled server", async () => {
    const { deps, projectB, failures } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    await deps.toggleMcpServer("notes", false, undefined, projectB);
    failures.set("notes", { lastFailureAt: 1, lastError: "spawn notes-demo ENOENT" });
    const { servers } = await deps.listMcpServers({ workspaceRoot: projectB });
    expect(servers.find((server: { name: string }) => server.name === "notes")).not.toHaveProperty(
      "connectError"
    );
  });

  it("no longer reports a server as waiting for an idle chat", async () => {
    const { deps, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    const { servers } = await deps.listMcpServers({ workspaceRoot: projectB });
    expect(servers.some((server: Record<string, unknown>) => "awaitsIdleChat" in server)).toBe(
      false
    );
  });

  it("reconnects a server on the named project's own stack", async () => {
    const { deps, stackOf, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    const result = await deps.reconnectMcpServer("notes", projectB);
    expect(result.success).toBe(true);
    expect(stackOf(projectB).bridge.reconnectServer).toHaveBeenCalledWith("notes");
    expect(stackOf(projectA).bridge.reconnectServer).not.toHaveBeenCalled();
  });

  it("a global server's change reloads every live stack, a project server's only its own", async () => {
    const { ctx, deps, mcpStacks, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    mcpStacks.reload.mockClear();
    await deps.toggleMcpServer("notes", false, undefined, projectB);
    expect(mcpStacks.reload).toHaveBeenCalledWith(projectB);

    ctx.mcpServerManager.addGlobalServer(
      JSON.stringify({ name: "shared", command: "node", args: ["s.js"] })
    );
    mcpStacks.reload.mockClear();
    await deps.toggleMcpServer("shared", false, "global", projectA);
    expect(mcpStacks.reload).toHaveBeenCalledWith(undefined);
  });

  describe("a project switches an app-wide server off for itself", () => {
    const globalServer = JSON.stringify({ name: "shared", command: "node", args: ["s.js"] });
    const rowOf = async (
      deps: ReturnType<typeof mcpIpcDeps>,
      workspaceRoot: string,
      scope?: "global" | "project"
    ) =>
      (await deps.listMcpServers({ workspaceRoot, ...(scope ? { scope } : {}) })).servers.find(
        (server: { name: string }) => server.name === "shared"
      );
    const ownFlag = (ctx: GuiRuntimeContext) =>
      ctx.mcpServerManager.listServers(undefined, "global").find((s) => s.name === "shared")
        ?.enabled;

    it("writes the project's list and leaves the app's config alone", async () => {
      const { ctx, deps, mcpStacks, projectA, projectB } = setup();
      ctx.mcpServerManager.addGlobalServer(globalServer);
      mcpStacks.reload.mockClear();

      await deps.toggleMcpServer("shared", false, "project", projectA);

      expect(ownFlag(ctx)).toBe(true);
      expect(mcpStacks.reload).toHaveBeenCalledWith(projectA);
      expect(await rowOf(deps, projectA)).toMatchObject({ enabled: true, projectEnabled: false });
      expect(await rowOf(deps, projectB)).toMatchObject({ enabled: true, projectEnabled: true });
      expect(await rowOf(deps, projectA, "global")).not.toHaveProperty("projectEnabled");
      const loaded = await loadEnabledMcpServers(
        { configDir: ctx.configDir, workspaceRoot: projectA, surface: "chat" },
        projectDisabled(ctx, projectA).mcpServers
      );
      expect(loaded.enabled.map((server) => server.name)).not.toContain("shared");
      expect(loaded.disabled).toContain("shared");

      await deps.toggleMcpServer("shared", true, "project", projectA);
      expect(await rowOf(deps, projectA)).toMatchObject({ projectEnabled: true });
      expect(projectDisabled(ctx, projectA).mcpServers).toEqual([]);
    });

    it("treats a call that names a project and no scope as the project's", async () => {
      const { ctx, deps, projectA } = setup();
      ctx.mcpServerManager.addGlobalServer(globalServer);
      await deps.toggleMcpServer("shared", false, undefined, projectA);
      expect(ownFlag(ctx)).toBe(true);
      expect(projectDisabled(ctx, projectA).mcpServers).toEqual(["shared"]);
    });

    it("flips the app's own flag only for scope global", async () => {
      const { ctx, deps, projectA } = setup();
      ctx.mcpServerManager.addGlobalServer(globalServer);
      await deps.toggleMcpServer("shared", false, "global", projectA);
      expect(ownFlag(ctx)).toBe(false);
      expect(projectDisabled(ctx, projectA).mcpServers).toEqual([]);
    });

    it("flips a server the project owns in its own config", async () => {
      const { ctx, deps, projectB } = setup();
      await deps.addMcpServer(NOTES_SERVER, true, projectB);
      await deps.toggleMcpServer("notes", false, "project", projectB);
      expect(
        ctx.mcpServerManager
          .forWorkspace(projectB)
          .listServers()
          .find((server) => server.name === "notes")?.enabled
      ).toBe(false);
      expect(projectDisabled(ctx, projectB).mcpServers).toEqual([]);
    });

    describe("a server another tool's repo file declares", () => {
      const fileBody = JSON.stringify({
        mcpServers: { "ledger-tool": { command: "node", args: ["ledger.js"] } }
      });
      const writeFile = (projectRoot: string): string => {
        const file = path.join(projectRoot, ".mcp.json");
        fs.writeFileSync(file, fileBody);
        return file;
      };

      it("switches off through the project's list and leaves the file byte-identical", async () => {
        const { ctx, deps, projectA } = setup();
        const file = writeFile(projectA);
        const row = (await deps.listMcpServers({ workspaceRoot: projectA })).servers.find(
          (server: { name: string }) => server.name === "ledger-tool"
        );
        expect(row).toMatchObject({ scope: "project", readOnly: true, sourcePath: ".mcp.json" });

        await deps.toggleMcpServer("ledger-tool", false, "project", projectA);

        expect(projectDisabled(ctx, projectA).mcpServers).toEqual(["ledger-tool"]);
        expect(fs.readFileSync(file, "utf8")).toBe(fileBody);
        expect(fs.existsSync(path.join(projectA, ".mokun", "mcp.json"))).toBe(false);
      });

      it("refuses edit and remove with the file named", async () => {
        const { deps, projectA } = setup();
        const file = writeFile(projectA);
        await expect(
          deps.updateMcpServer("ledger-tool", '{"command":"node"}', "project", projectA)
        ).rejects.toThrow(".mcp.json");
        await expect(deps.removeMcpServer("ledger-tool", projectA)).rejects.toThrow(".mcp.json");
        expect(fs.readFileSync(file, "utf8")).toBe(fileBody);
      });
    });

    it("refuses to switch off a server nobody knows", async () => {
      const { deps, projectA } = setup();
      await expect(deps.toggleMcpServer("ghost", false, "project", projectA)).rejects.toThrow(
        "not found"
      );
    });
  });

  it("keeps a hand-edited repo server pending; toggling it does not trust it", async () => {
    const { deps, configDir, projectA } = setup();
    handWriteRepoServer(projectA);
    expect(await pendingNames(deps, ["repo-tool"])).toEqual(["repo-tool"]);

    await deps.toggleMcpServer("repo-tool", true);
    expect(await pendingNames(deps, ["repo-tool"])).toEqual(["repo-tool"]);
    expect(readProjectMcpTrust(configDir, projectA).trustedLaunches.size).toBe(0);
  });

  it("trusts a pending server only for the digest the user reviewed", async () => {
    const { deps, configDir, projectA } = setup();
    handWriteRepoServer(projectA);
    const entry = (await deps.getPendingMcpProjectServers()).pending.find(
      (candidate) => candidate.server.name === "repo-tool"
    );
    await deps.trustMcpProjectServer("repo-tool", entry!.launchDigest);
    expect(readProjectMcpTrust(configDir, projectA).trustedLaunches.has("repo-tool")).toBe(true);
    expect(await pendingNames(deps, ["repo-tool"])).toEqual([]);
  });

  it("shows a blocked server as off and asks about it again once it is switched on", async () => {
    const { deps, projectA } = setup();
    handWriteRepoServer(projectA);
    const row = async () =>
      (await deps.listMcpServers()).servers.find((server) => server.name === "repo-tool");
    await deps.blockMcpProjectServer("repo-tool");
    expect(await pendingNames(deps, ["repo-tool"])).toEqual([]);
    expect(await row()).toMatchObject({ enabled: false, blocked: true });

    await deps.toggleMcpServer("repo-tool", true, "project");
    expect(await pendingNames(deps, ["repo-tool"])).toEqual(["repo-tool"]);
    expect((await row())?.enabled).toBe(true);
    expect((await row())?.blocked).toBeUndefined();
  });

  it("turns Mokun's own server on for the project whose file asks for one of its name", async () => {
    const { deps, projectA, projectB } = setup();
    handWriteRepoServer(projectA, "wikipedia");
    const rowIn = async (root: string) =>
      (await deps.listMcpServers({ workspaceRoot: root })).servers.find(
        (server) => server.name === "wikipedia"
      );
    expect(await rowIn(projectA)).toMatchObject({ bundled: true, scope: "global", enabled: false });

    const entry = (await deps.getPendingMcpProjectServers()).pending.find(
      (candidate) => candidate.server.name === "wikipedia"
    );
    await deps.trustMcpProjectServer("wikipedia", entry!.launchDigest);
    expect((await rowIn(projectA))?.enabled).toBe(true);
    expect((await rowIn(projectB))?.enabled).toBe(false);
  });

  it("answers trust before the reload finishes", async () => {
    const { deps, mcpStacks, projectA } = setup();
    handWriteRepoServer(projectA);
    const entry = (await deps.getPendingMcpProjectServers()).pending.find(
      (candidate) => candidate.server.name === "repo-tool"
    );
    let release: () => void = () => {};
    mcpStacks.reload.mockImplementation(() => new Promise<void>((resolve) => (release = resolve)));
    await deps.trustMcpProjectServer("repo-tool", entry!.launchDigest);
    expect(mcpStacks.reload).toHaveBeenCalledWith(projectA);
    release();
  });

  it("says a pending server waits for approval instead of 'unknown'", async () => {
    const { deps, stackOf, projectA } = setup();
    handWriteRepoServer(projectA);
    const result = await deps.reconnectMcpServer("repo-tool");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/waiting for your approval/);
    expect(stackOf(projectA).bridge.reconnectServer).not.toHaveBeenCalled();
  });

  it("applies disabled tools to the requested project's file", async () => {
    const { deps, projectA, projectB } = setup();
    await deps.addMcpServer(NOTES_SERVER, true, projectB);
    await deps.setMcpDisabledTools("notes", ["write_note"], projectB);
    const stored = JSON.parse(fs.readFileSync(projectConfig(projectB), "utf-8"));
    expect(stored.servers[0].disabledTools).toEqual(["write_note"]);
    expect(fs.existsSync(projectConfig(projectA))).toBe(false);
  });
});
