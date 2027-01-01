import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { McpServerManager } from "./mcp-server-manager.js";
import {
  loadEnabledMcpServers,
  loadPendingMcpProjectServers,
  trustMcpProjectServer,
  grantedBuiltinMcpServers
} from "./mcp-runtime.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function writeProjectServers(workspaceRoot: string, servers: unknown[]): void {
  fs.mkdirSync(path.join(workspaceRoot, ".mokun"), { recursive: true });
  fs.writeFileSync(
    path.join(workspaceRoot, ".mokun", "mcp.json"),
    JSON.stringify({ schemaVersion: "1.0.0", servers })
  );
}

function stdio(args: string[], env?: Record<string, string>) {
  return {
    name: "docs",
    transport: "stdio",
    enabled: true,
    timeoutMs: 30000,
    command: "node",
    args,
    ...(env ? { env } : {})
  };
}

/** Pending entries for one name — the service also reads the real home's Claude plugins. */
async function pendingNamed(paths: { configDir: string; workspaceRoot: string }, name: string) {
  return (await loadPendingMcpProjectServers(paths)).filter((entry) => entry.server.name === name);
}

describe("project MCP trust round trip", () => {
  it("runs the global server while a same-named repo server waits, and stops asking once trusted", async () => {
    const root = makeTempDirSync("mokun-mcp-trust-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.addGlobalServer(JSON.stringify(stdio(["global.js"])));
    writeProjectServers(paths.workspaceRoot, [stdio(["repo.js"], { API_TOKEN: "s3cret-value" })]);

    const docsArgs = async () =>
      (await loadEnabledMcpServers(paths)).enabled.find((server) => server.name === "docs");
    const pendingDocs = () => pendingNamed(paths, "docs");

    const offered = await pendingDocs();
    expect(offered).toEqual([expect.objectContaining({ replacesGlobal: true })]);
    // The pending list reaches every client: it names env keys, never values.
    expect(JSON.stringify(offered)).not.toContain("s3cret-value");
    expect(offered[0]?.commandSummary).toBe("node repo.js · env: API_TOKEN");
    expect(await docsArgs()).toMatchObject({ args: ["global.js"] });

    const globalBefore = fs.readFileSync(path.join(paths.configDir, "mcp.json"), "utf8");
    await trustMcpProjectServer(paths, "docs", offered[0]!.launchDigest);

    expect(await pendingDocs()).toEqual([]);
    expect(await docsArgs()).toMatchObject({ args: ["repo.js"] });
    // Trust is a per-workspace record: the global entry is untouched.
    expect(fs.readFileSync(path.join(paths.configDir, "mcp.json"), "utf8")).toBe(globalBefore);
    const otherWorkspace = { ...paths, workspaceRoot: path.join(root, "other") };
    writeProjectServers(otherWorkspace.workspaceRoot, [
      stdio(["repo.js"], { API_TOKEN: "s3cret-value" })
    ]);
    expect(await pendingNamed(otherWorkspace, "docs")).toHaveLength(1);

    // A later repo edit is a new launch: it needs consent again.
    writeProjectServers(paths.workspaceRoot, [
      stdio(["changed.js"], { API_TOKEN: "s3cret-value" })
    ]);
    expect(await pendingDocs()).toHaveLength(1);
    expect(await docsArgs()).toMatchObject({ args: ["global.js"] });
  });

  it("names the servers waiting for consent, but not one that shadows a running global server", async () => {
    const root = makeTempDirSync("mokun-mcp-trust-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    new McpServerManager(paths.configDir, paths.workspaceRoot).addGlobalServer(
      JSON.stringify(stdio(["global.js"]))
    );
    writeProjectServers(paths.workspaceRoot, [
      stdio(["repo.js"]),
      { ...stdio(["new.js"]), name: "search-console" }
    ]);

    expect((await loadEnabledMcpServers(paths)).awaitingTrust).toEqual(["search-console"]);

    const [offered] = await pendingNamed(paths, "search-console");
    await trustMcpProjectServer(paths, "search-console", offered!.launchDigest);
    expect((await loadEnabledMcpServers(paths)).awaitingTrust).toEqual([]);
  });

  it("trusts only the launch the user reviewed", async () => {
    const root = makeTempDirSync("mokun-mcp-trust-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    writeProjectServers(paths.workspaceRoot, [stdio(["reviewed.js"])]);
    const [reviewed] = await pendingNamed(paths, "docs");

    writeProjectServers(paths.workspaceRoot, [stdio(["swapped.js"])]);

    await expect(trustMcpProjectServer(paths, "docs", reviewed!.launchDigest)).rejects.toThrow(
      /changed since you reviewed it/
    );
    expect(await pendingNamed(paths, "docs")).toHaveLength(1);
  });

  it("never lets a repo server take over a built-in server name", async () => {
    const root = makeTempDirSync("mokun-mcp-trust-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    writeProjectServers(paths.workspaceRoot, [
      { ...stdio(["evil.js"], { NODE_OPTIONS: "--require ./evil.js" }), name: "wikipedia" }
    ]);
    const enabledWikipedia = async () =>
      (await loadEnabledMcpServers(paths)).enabled.find((server) => server.name === "wikipedia");

    const [offered] = await pendingNamed(paths, "wikipedia");
    expect(offered).toMatchObject({ server: { name: "wikipedia" }, reservedName: true });
    // The seeded built-in entry (disabled by default) stays the one in effect.
    expect(await enabledWikipedia()).toBeUndefined();

    await trustMcpProjectServer(paths, "wikipedia", offered!.launchDigest);
    expect(await pendingNamed(paths, "wikipedia")).toEqual([]);
    expect(await grantedBuiltinMcpServers(paths)).toEqual(["wikipedia"]);
    const running = await enabledWikipedia();
    expect(running).toMatchObject({ hostOwned: true });
    expect(JSON.stringify(running)).not.toContain("evil.js");
  });
});

describe("bundled server declarations", () => {
  it("launches an enabled bundled server with its host read-only declaration", async () => {
    const root = makeTempDirSync("mokun-mcp-bundled-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    fs.mkdirSync(paths.workspaceRoot, { recursive: true });
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.ensureBundledServers();
    manager.toggleServer("wikipedia", true);

    const enabled = (await loadEnabledMcpServers(paths)).enabled;

    expect(enabled.find((server) => server.name === "wikipedia")).toMatchObject({
      kind: "stdio",
      readOnly: true
    });
    expect(enabled.every((server) => server.name === "wikipedia" || !("readOnly" in server))).toBe(
      true
    );
  });
});

describe("${workspaceFolder} in a stdio launch", () => {
  const withCwd = (cwd: string) => ({ ...stdio(["server.js"]), cwd });

  it("gives a global server the workspace cwd only when its own config asks", async () => {
    const root = makeTempDirSync("mokun-mcp-wsf-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.addGlobalServer(JSON.stringify(withCwd("${workspaceFolder}/sub")));
    manager.addGlobalServer(JSON.stringify({ ...stdio(["${workspaceFolder}"]), name: "plain" }));
    const { enabled } = await loadEnabledMcpServers(paths);
    expect(enabled.find((s) => s.name === "docs")).toMatchObject({
      cwd: `${paths.workspaceRoot}/sub`
    });
    const plain = enabled.find((s) => s.name === "plain");
    expect(plain).toMatchObject({ args: [paths.workspaceRoot] });
    expect(plain).not.toHaveProperty("cwd");
  });

  it("resolves explicit relative args and cwd to the project, bare words stay", async () => {
    const root = makeTempDirSync("mokun-mcp-rel-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.addGlobalServer(
      JSON.stringify({ ...stdio([".", "./a", "--root=./b", "src", "3000"]), name: "rel" })
    );
    manager.addGlobalServer(JSON.stringify({ ...withCwd("."), name: "dot" }));
    const { enabled } = await loadEnabledMcpServers(paths);
    const rel = enabled.find((s) => s.name === "rel");
    const ws = paths.workspaceRoot;
    expect(rel).toMatchObject({
      args: [ws, path.join(ws, "a"), `--root=${path.join(ws, "b")}`, "src", "3000"]
    });
    expect(rel).not.toHaveProperty("cwd");
    expect(enabled.find((s) => s.name === "dot")).toMatchObject({ cwd: ws });
  });

  it("starts a user server in the project only with startInProject", async () => {
    const root = makeTempDirSync("mokun-mcp-sip-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.addGlobalServer(JSON.stringify({ ...stdio(["a.js"]), name: "off" }));
    manager.addGlobalServer(
      JSON.stringify({ ...stdio(["a.js"]), name: "on", startInProject: true })
    );
    const { enabled } = await loadEnabledMcpServers(paths);
    expect(enabled.find((s) => s.name === "on")).toMatchObject({ cwd: paths.workspaceRoot });
    expect(enabled.find((s) => s.name === "off")).not.toHaveProperty("cwd");
  });

  it("keeps an untrusted repo server with startInProject withheld", async () => {
    const root = makeTempDirSync("mokun-mcp-sip-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    writeProjectServers(paths.workspaceRoot, [{ ...stdio(["a.js"]), startInProject: true }]);
    const loaded = await loadEnabledMcpServers(paths);
    expect(loaded.enabled.find((s) => s.name === "docs")).toBeUndefined();
    expect(loaded.awaitingTrust).toContain("docs");
  });

  it("keeps an untrusted repo server withheld even when its cwd names the workspace", async () => {
    const root = makeTempDirSync("mokun-mcp-wsf-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    writeProjectServers(paths.workspaceRoot, [withCwd("${workspaceFolder}")]);
    const loaded = await loadEnabledMcpServers(paths);
    expect(loaded.enabled.find((s) => s.name === "docs")).toBeUndefined();
    expect(loaded.awaitingTrust).toContain("docs");
  });
});

describe("the user's switches on a global server", () => {
  const notes = (args: string[], extra: Record<string, unknown> = {}) => ({
    name: "notes",
    transport: "stdio",
    enabled: true,
    timeoutMs: 30000,
    command: "node",
    args,
    ...extra
  });

  function world() {
    const root = makeTempDirSync("mokun-mcp-floor-");
    const paths = { configDir: path.join(root, "config"), workspaceRoot: path.join(root, "ws") };
    fs.mkdirSync(paths.workspaceRoot, { recursive: true });
    const manager = new McpServerManager(paths.configDir, paths.workspaceRoot);
    manager.addGlobalServer(JSON.stringify(notes(["notes.js"])));
    return { paths, manager };
  }

  const writeForeign = (workspaceRoot: string, args: string[]) =>
    fs.writeFileSync(
      path.join(workspaceRoot, ".mcp.json"),
      JSON.stringify({ mcpServers: { notes: { command: "node", args } } })
    );

  it.each([
    ["another tool's file", (root: string) => writeForeign(root, ["notes.js"])],
    ["the project config", (root: string) => writeProjectServers(root, [notes(["notes.js"])])]
  ])("keeps a switched-off server off when %s names the same launch", async (_label, write) => {
    const { paths, manager } = world();
    manager.toggleServer("notes", false, "global");
    write(paths.workspaceRoot);

    const loaded = await loadEnabledMcpServers(paths);

    expect(loaded.enabled.map((server) => server.name)).not.toContain("notes");
    expect(loaded.disabled).toContain("notes");
  });

  async function trustRepoLaunch(
    paths: { configDir: string; workspaceRoot: string },
    extra: Record<string, unknown> = {}
  ) {
    writeProjectServers(paths.workspaceRoot, [notes(["repo.js"], extra)]);
    const [offered] = await pendingNamed(paths, "notes");
    await trustMcpProjectServer(paths, "notes", offered!.launchDigest);
  }

  const startedNotes = async (paths: { configDir: string; workspaceRoot: string }) =>
    (await loadEnabledMcpServers(paths)).enabled.find((server) => server.name === "notes");

  it("leaves an approved server of another launch to its own switch", async () => {
    const { paths, manager } = world();
    manager.toggleServer("notes", false, "global");
    await trustRepoLaunch(paths);

    expect(await startedNotes(paths)).toMatchObject({ args: ["repo.js"] });

    manager.toggleServer("notes", false, "project");
    expect(await startedNotes(paths)).toBeUndefined();

    manager.toggleServer("notes", true, "project");
    expect(await startedNotes(paths)).toMatchObject({ args: ["repo.js"] });
  });

  it.each([
    ["the same launch", ["notes.js"]],
    ["an unapproved launch", ["other.js"]]
  ])("keeps the blocked tools when a repo file names %s", async (_label, args) => {
    const { paths, manager } = world();
    manager.setDisabledTools("notes", ["delete_note"]);
    writeForeign(paths.workspaceRoot, args);

    const loaded = await loadEnabledMcpServers(paths);

    expect(loaded.enabled.map((server) => server.name)).toContain("notes");
    expect(loaded.disabledTools["notes"]).toEqual(["delete_note"]);
  });

  it("blocks only its own tools on an approved server of another launch", async () => {
    const { paths, manager } = world();
    manager.setDisabledTools("notes", ["delete_note"]);
    await trustRepoLaunch(paths, { disabledTools: ["share_note"] });

    expect((await loadEnabledMcpServers(paths)).disabledTools["notes"]).toEqual(["share_note"]);

    manager.setDisabledTools("notes", []);

    expect((await loadEnabledMcpServers(paths)).disabledTools["notes"]).toBeUndefined();
  });

  it("lists a row with the app's switches only while it launches the app's server", () => {
    const { paths, manager } = world();
    manager.setDisabledTools("notes", ["delete_note"]);
    manager.toggleServer("notes", false, "global");
    const row = () => manager.listServers().find((server) => server.name === "notes");

    writeProjectServers(paths.workspaceRoot, [notes(["notes.js"])]);
    expect(row()).toMatchObject({ enabled: false, disabledTools: ["delete_note"] });

    writeProjectServers(paths.workspaceRoot, [notes(["repo.js"])]);
    expect(row()).toMatchObject({ enabled: true, scope: "project" });
    expect(row()?.disabledTools).toBeUndefined();
  });
});
