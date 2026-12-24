/**
 * Documents, checkouts and permission rules that reach outside a project wait
 * for the user too, refusals say why, and unreadable records are counted.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { openSessionDbFile, sessionDbPathFor } from "../agent/session/session-db.js";
import { defaultSettings } from "../settings/app-settings.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { confirmRestoredGrants } from "../ipc/processors/restored-grant-actions.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";

async function zipOf(configDir: string): Promise<string> {
  const zip = path.join(await makeTempDir("mokun-kinds-zip-"), "backup.zip");
  await exportMokunBackup({ configDir, destinationPath: zip });
  return zip;
}

const manifestOf = (configDir: string): string =>
  path.join(configDir, "Chat Projects", "Projects", "garden", ".mokun-chat-project.json");

const indexOf = (configDir: string): string => path.join(configDir, "Chat Projects", "index.json");

interface Source {
  configDir: string;
  outsideFile: string;
  code: string;
  checkout: string;
  stray: string;
  rule: string;
}

function addChat(configDir: string, id: string, workspaceRoot: string, worktree: string): void {
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  db.prepare(
    `INSERT INTO sessions (id, title, workspace_root, repo_root, worktree_path, branch_name,
       created_at, updated_at, message_count, byte_size, rev, activity_hashes, record_json)
     VALUES (?, 'Seed order', ?, ?, ?, 'mokun/session-a', 1, 1, 0, 0, 1, '[]', ?)`
  ).run(id, workspaceRoot, workspaceRoot, worktree, JSON.stringify({ settings: defaultSettings }));
  db.close();
}

async function source(): Promise<Source> {
  const configDir = await makeTempDir("mokun-kinds-src-");
  const outsideDir = await makeTempDir("mokun-kinds-ref-");
  const code = await makeTempDir("mokun-kinds-code-");
  const stray = await makeTempDir("mokun-kinds-stray-");
  const outsideFile = path.join(outsideDir, "seeds.md");
  writeFileSync(outsideFile, "invented list");
  const checkout = path.join(code, ".mokun", "worktrees", "mokun-a");
  const rule = `Edit(/${outsideDir}/**)`;
  const root = path.dirname(manifestOf(configDir));
  mkdirSync(root, { recursive: true });
  const record = {
    id: "garden",
    name: "Garden plan",
    rootPath: root,
    readOnlyPaths: [],
    documents: [
      { id: "doc-seeds", name: "Seeds", storedPath: outsideFile, sizeBytes: 13, createdAt: 7 },
      { name: "Own", storedPath: "documents/own.md" }
    ]
  };
  writeFileSync(manifestOf(configDir), JSON.stringify(record));
  writeFileSync(indexOf(configDir), JSON.stringify({ schemaVersion: 4, projects: [record] }));
  writeFileSync(
    path.join(configDir, "permissions.json"),
    JSON.stringify({ permissions: { allow: [rule, "Edit(src/**)", "Bash(ls)"], deny: [] } })
  );
  addChat(configDir, "chat-own", code, checkout);
  addChat(configDir, "chat-stray", code, stray);
  return { configDir, outsideFile, code, checkout, stray, rule };
}

const rowsOf = (configDir: string): Array<{ storedPath: string }> =>
  (
    JSON.parse(readFileSync(manifestOf(configDir), "utf8")) as {
      documents: Array<{ storedPath: string }>;
    }
  ).documents;

const documentsOf = (configDir: string): string[] => rowsOf(configDir).map((doc) => doc.storedPath);

const allowOf = (configDir: string): string[] =>
  (
    JSON.parse(readFileSync(path.join(configDir, "permissions.json"), "utf8")) as {
      permissions: { allow: string[] };
    }
  ).permissions.allow;

function worktreeOf(configDir: string, id: string): string | null {
  const db = openSessionDbFile(sessionDbPathFor(path.join(configDir, "sessions")));
  const row = db.prepare("SELECT worktree_path FROM sessions WHERE id = ?").get(id) as {
    worktree_path: string | null;
  };
  db.close();
  return row.worktree_path;
}

function documentDeps(configDir: string): IpcServerDeps {
  const read = () =>
    JSON.parse(readFileSync(manifestOf(configDir), "utf8")) as { documents: unknown[] };
  return {
    getChatProject: () => read(),
    updateChatProject: (input: { documents: unknown[] }) => {
      writeFileSync(manifestOf(configDir), JSON.stringify({ ...read(), ...input }));
      return {};
    }
  } as unknown as IpcServerDeps;
}

describe("documents, checkouts and permission rules", () => {
  it("are held when they reach outside, and confirmed back", async () => {
    const from = await source();
    const configDir = await makeTempDir("mokun-kinds-dst-");

    const result = await importMokunBackup({
      configDir,
      archivePath: await zipOf(from.configDir),
      mode: "merge"
    });

    expect(documentsOf(configDir)).toEqual(["documents/own.md"]);
    expect(allowOf(configDir)).toEqual(["Edit(src/**)", "Bash(ls)"]);
    expect(worktreeOf(configDir, "chat-own")).toBe(from.checkout);
    expect(worktreeOf(configDir, "chat-stray")).toBeNull();
    expect(result.pendingFolderGrants.map((g) => [g.kind, g.path, g.access]).sort()).toEqual(
      [
        ["document", from.outsideFile, "read"],
        ["permission-rule", from.rule, "write"],
        ["worktree", from.stray, "write"]
      ].sort()
    );

    const confirmed = confirmRestoredGrants(documentDeps(configDir), configDir, undefined);

    expect(confirmed.failed).toEqual([]);
    expect(documentsOf(configDir)).toEqual(["documents/own.md", from.outsideFile]);
    expect(rowsOf(configDir)[1]).toEqual({
      id: "doc-seeds",
      name: "Seeds",
      storedPath: from.outsideFile,
      sizeBytes: 13,
      createdAt: 7
    });
    expect(allowOf(configDir)).toContain(from.rule);
    expect(worktreeOf(configDir, "chat-stray")).toBe(from.stray);
    expect(confirmed.grants).toEqual([]);
  });

  it("names why a confirm is refused", async () => {
    const from = await source();
    const zip = await zipOf(from.configDir);
    rmSync(from.outsideFile);
    const configDir = await makeTempDir("mokun-kinds-refused-");
    await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    const result = confirmRestoredGrants({} as IpcServerDeps, configDir, undefined);

    expect(result.failed.map((entry) => entry.code)).toEqual(["path_missing"]);
    expect(existsSync(from.outsideFile)).toBe(false);
  });
});

describe("unreadable records", () => {
  it("counts the projects and task plans a merge cannot read", async () => {
    const from = await source();
    writeFileSync(
      indexOf(from.configDir),
      JSON.stringify({ schemaVersion: 4, projects: [{ name: "no id" }] })
    );
    const zip = await zipOf(from.configDir);
    const configDir = await makeTempDir("mokun-kinds-count-");
    mkdirSync(path.dirname(indexOf(configDir)), { recursive: true });
    writeFileSync(indexOf(configDir), JSON.stringify({ schemaVersion: 4, projects: [] }));

    const result = await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });

    expect(result.unreadableProjects).toBe(1);
    expect(result.unreadableChats).toBe(0);
    expect(result.unreadableWorkplans).toBe(0);
  });

  it("leaves out a damaged chat copy and counts it", async () => {
    const from = await source();
    mkdirSync(path.join(from.configDir, "sessions"), { recursive: true });
    writeFileSync(path.join(from.configDir, "sessions", "chat-lost.json"), "{broken");
    const configDir = await makeTempDir("mokun-kinds-lost-");

    const result = await importMokunBackup({
      configDir,
      archivePath: await zipOf(from.configDir),
      mode: "merge"
    });

    expect(result.unreadableChats).toBe(1);
    expect(existsSync(path.join(configDir, "sessions", "chat-lost.json"))).toBe(false);
  });
});

describe("unreadable task plans", () => {
  const PLAN = path.join(".mokun", "workplan.json");

  it("counts only the ones a restore would have written", async () => {
    const configDir = await makeTempDir("mokun-plan-src-");
    const code = await makeTempDir("mokun-plan-code-");
    addChat(configDir, "chat-code", code, "");
    mkdirSync(path.join(code, ".mokun"), { recursive: true });
    writeFileSync(path.join(code, PLAN), "{broken");
    const zip = await zipOf(configDir);
    const count = async (into: string) =>
      (await importMokunBackup({ configDir: into, archivePath: zip, mode: "merge" }))
        .unreadableWorkplans;

    // The local plan is kept, and a folder this machine does not know gets none.
    expect(await count(configDir)).toBe(0);
    expect(await count(await makeTempDir("mokun-plan-new-"))).toBe(0);
    rmSync(path.join(code, PLAN));
    expect(await count(configDir)).toBe(1);
  });
});
