import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { defaultSettings, getSessionsDir, type TurnFidelityPlane } from "@mokun/runtime";
import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { FocusCell } from "./focus-cell.js";
import { sessionIpcDeps } from "./ipc-deps-session.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

const SESSION_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SESSION_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function writeSessionFile(id: string, workspaceRoot: string, title: string): string {
  const file = path.join(getSessionsDir(), `${id}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      {
        schemaVersion: 1,
        data: {
          id,
          title,
          workspaceRoot,
          projectName: path.basename(workspaceRoot),
          createdAt: 1,
          updatedAt: 2,
          settings: defaultSettings,
          messages: [
            { id: `${id}-m0`, role: "user", text: "open the thing", createdAt: 1, order: 0 },
            { id: `${id}-m1`, role: "assistant", text: "done", createdAt: 2, order: 1 }
          ]
        }
      },
      null,
      2
    )
  );
  return file;
}

function listDeps(workspaceRoot: string, sessionId: string) {
  const ctx = {
    sessionId,
    workspaceRoot,
    isChatMode: false,
    configDir: workspaceRoot
  } as unknown as GuiRuntimeContext;
  return sessionIpcDeps(ctx, {} as TurnFidelityPlane);
}

describe("listSessions IPC dep", () => {
  it("reads without writing: a list never rewrites a session file", async () => {
    vi.stubEnv("HOME", await makeTempDir("mokun-list-nowrite-home-"));
    const workspaceRoot = path.join(process.env.HOME!, "Project");
    mkdirSync(workspaceRoot, { recursive: true });
    mkdirSync(getSessionsDir(), { recursive: true });
    const fileA = writeSessionFile(SESSION_A, workspaceRoot, "First chat");
    const before = statSync(fileA);

    const deps = listDeps(workspaceRoot, SESSION_A);
    const rows = deps.listSessions();
    const after = statSync(fileA);

    expect(rows.map((row) => row.id)).toContain(SESSION_A);
    expect(rows.find((row) => row.id === SESSION_A)?.title).toBe("First chat");
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.size).toBe(before.size);
    // A focused chat with no file yet stays unsaved — listing must not
    // materialize it (the old flush wrote through saveCurrentSession here).
    deps.listSessions();
    expect(existsSync(path.join(getSessionsDir(), `${SESSION_B}.json`))).toBe(false);
    expect(existsSync(fileA)).toBe(true);
  });
});

const SESSION_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SESSION_D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const SESSION_E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

function writeProject(configDir: string, folder: string, manifest: object): string {
  const root = path.join(configDir, "Chat Projects", "Projects", folder);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, ".mokun-chat-project.json"), JSON.stringify(manifest));
  return root;
}

function treeDeps(
  configDir: string,
  mode: { isChatMode: boolean },
  audience: "host" | "phone" = "host"
) {
  const ctx = {
    sessionId: SESSION_A,
    workspaceRoot: configDir,
    isChatMode: mode.isChatMode,
    configDir,
    sessionHost: { hasFocus: () => false },
    projects: { get: (root: string) => ({ root }) }
  } as unknown as GuiRuntimeContext;
  const cell = {
    audience,
    hasFocus: () => false,
    sessionId: () => SESSION_A
  } as unknown as FocusCell;
  return sessionIpcDeps(ctx, {} as TurnFidelityPlane, cell);
}

describe("listSessions IPC dep, scope all", () => {
  async function seed() {
    vi.stubEnv("HOME", await makeTempDir("mokun-list-tree-home-"));
    const configDir = path.join(process.env.HOME!, "config");
    mkdirSync(getSessionsDir(), { recursive: true });
    const alpha = writeProject(configDir, "alpha", { id: "alpha-id", name: "Alpha" });
    const beta = writeProject(configDir, "beta", { id: "beta-id", name: "Beta" });
    const mockups = writeProject(configDir, "mockups", {
      id: "mockups-id",
      name: "Mockups",
      design: { outputType: "deck" }
    });
    const shared = path.join(configDir, "Chat Workspace");
    mkdirSync(shared, { recursive: true });
    const repo = path.join(process.env.HOME!, "repo");
    mkdirSync(repo, { recursive: true });
    writeSessionFile(SESSION_A, alpha, "In alpha");
    writeSessionFile(SESSION_B, beta, "In beta");
    writeSessionFile(SESSION_C, mockups, "A deck");
    writeSessionFile(SESSION_D, shared, "Scratch");
    writeSessionFile(SESSION_E, repo, "In the repo");
    return { configDir, alpha, beta, mockups, shared, repo };
  }

  it("a chat runtime lists every chat project's chats with their project, designs on request", async () => {
    const { configDir, alpha, beta, shared } = await seed();
    const deps = treeDeps(configDir, { isChatMode: true });
    const rows = deps.listSessions({ scope: "all" }) as unknown as Array<Record<string, unknown>>;
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect([...byId.keys()].sort()).toEqual([SESSION_A, SESSION_B, SESSION_D]);
    expect(byId.get(SESSION_A)).toMatchObject({
      workspaceRoot: alpha,
      projectId: "alpha-id",
      projectName: "Alpha",
      kind: "chat",
      title: "In alpha"
    });
    expect(byId.get(SESSION_B)).toMatchObject({ workspaceRoot: beta, projectId: "beta-id" });
    expect(byId.get(SESSION_D)).toMatchObject({
      workspaceRoot: shared,
      projectId: "default-chat"
    });
    const withDesigns = deps.listSessions({
      scope: "all",
      includeDesigns: true
    }) as unknown as Array<Record<string, unknown>>;
    expect(withDesigns.find((row) => row.id === SESSION_C)).toMatchObject({
      projectId: "mockups-id",
      projectDesign: true
    });
    expect(withDesigns).toHaveLength(4);
  });

  it("leaves the chats of an archived project out of the tree unless asked, and marks them", async () => {
    const { configDir, alpha, beta } = await seed();
    const record = (id: string, root: string, archivedAt?: number) => ({
      id,
      name: id,
      summary: "",
      rootPath: root,
      createdAt: 1,
      updatedAt: 1,
      documents: [],
      readOnlyPaths: [],
      ...(archivedAt ? { archivedAt } : {})
    });
    writeFileSync(
      path.join(configDir, "Chat Projects", "index.json"),
      JSON.stringify({
        schemaVersion: 4,
        projects: [record("alpha-id", alpha, 5), record("beta-id", beta)]
      })
    );
    const deps = treeDeps(configDir, { isChatMode: true });
    const ids = (params: object) =>
      (deps.listSessions({ scope: "all", ...params }) as unknown as Array<Record<string, unknown>>)
        .map((row) => row.id)
        .sort();
    expect(ids({})).toEqual([SESSION_B, SESSION_D]);
    const withArchived = deps.listSessions({
      scope: "all",
      includeArchivedProjects: true
    }) as unknown as Array<Record<string, unknown>>;
    expect(withArchived.find((row) => row.id === SESSION_A)).toMatchObject({
      projectId: "alpha-id",
      projectArchived: true
    });
    expect(withArchived.find((row) => row.id === SESSION_B)).not.toHaveProperty("projectArchived");
  });

  it("a code runtime lists the code sessions of every workspace that still exists", async () => {
    const { configDir, repo } = await seed();
    const gone = path.join(process.env.HOME!, "removed-repo");
    mkdirSync(gone, { recursive: true });
    writeSessionFile(SESSION_B, gone, "Old repo");
    rmSync(gone, { recursive: true });
    const deps = treeDeps(configDir, { isChatMode: false });
    const rows = deps.listSessions({ scope: "all" }) as unknown as Array<Record<string, unknown>>;
    expect(rows.map((row) => row.id)).toEqual([SESSION_E]);
    expect(rows[0]).toMatchObject({ workspaceRoot: repo, kind: "code", projectName: "repo" });
  });

  it("the param-less call and a phone keep their own listing", async () => {
    const { configDir, alpha } = await seed();
    const chat = treeDeps(configDir, { isChatMode: true });
    expect(chat.listSessions().map((row) => row.id)).toEqual(
      chat.listSessions({ scope: "focused" }).map((row) => row.id)
    );
    const phone = treeDeps(configDir, { isChatMode: false }, "phone");
    expect(phone.listSessions({ scope: "all" })).toEqual(phone.listSessions());
    const chatPhone = treeDeps(configDir, { isChatMode: true }, "phone");
    const rows = chatPhone.listSessions({ scope: "all" }) as unknown as Array<
      Record<string, unknown>
    >;
    expect(rows.find((row) => row.id === SESSION_E)).toMatchObject({ kind: "code" });
    expect(rows.find((row) => row.id === SESSION_E)).not.toHaveProperty("workspaceRoot");
    expect(rows.find((row) => row.id === SESSION_A)).toMatchObject({ workspaceRoot: alpha });
  });
});
