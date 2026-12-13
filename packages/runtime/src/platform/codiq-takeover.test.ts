import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { workspaceTrustKey } from "../mcp/project-trust.js";
import { createMemorySecretStore } from "../utils/os-secret-store.js";
import { codiqTakeoverPaths, takeOverCodiqInstall } from "./codiq-takeover.js";

function write(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** An invented old install: one chat project in the data dir, one code project outside. */
async function legacyInstall() {
  const homeDir = await makeTempDir("takeover-home-");
  const input = { platform: "darwin" as const, homeDir, env: {} };
  const paths = codiqTakeoverPaths(input);
  const project = path.join(paths.oldDir, "Chat Projects", "garden-plan");
  const codeRoot = path.join(homeDir, "work", "birdhouse");
  write(path.join(project, ".codiq", "settings.json"), JSON.stringify({ root: project }));
  write(path.join(project, ".codiq-chat-project.json"), JSON.stringify({ name: "Garden plan" }));
  write(
    path.join(project, "board.html"),
    '<div data-codiq-board="1"><script id="codiq-whiteboard-data"></script></div>'
  );
  write(
    path.join(paths.oldDir, "sessions", "s1.events.jsonl"),
    `${JSON.stringify({ file: path.join(project, ".codiq", "workplan.json") })}\n`
  );
  write(
    path.join(paths.oldDir, "mcp-project-trust.json"),
    JSON.stringify({
      blockedByWorkspace: { [workspaceTrustKey(fs.realpathSync(project))]: ["notes"] }
    })
  );
  write(path.join(paths.oldDir, "mcp.json"), '{"servers":{}}');
  write(path.join(codeRoot, ".codiq", "workplan.json"), '{"steps":[]}');
  write(path.join(codeRoot, ".codiq", "worktrees", "w1", "README.md"), "linked tree");
  write(path.join(paths.oldHome, "models", "tiny.bin"), "weights");
  write(path.join(paths.oldHome, "run", "runtime.lock"), "lease");
  const db = new DatabaseSync(path.join(paths.oldDir, "sessions", "sessions.db"));
  db.exec(
    "CREATE TABLE sessions (id TEXT, workspace_root TEXT, record_json TEXT, turns INTEGER);" +
      "CREATE VIRTUAL TABLE notes_fts USING fts5(content);"
  );
  const insert = db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)");
  insert.run("a", project, JSON.stringify({ cwd: project }), 3);
  insert.run("b", codeRoot, "{}", 1);
  db.prepare("INSERT INTO notes_fts VALUES (?)").run(project);
  db.close();
  // Mokun's own first launch already wrote a log and a config file before the runtime ran.
  write(path.join(paths.newDir, "logs", "runtime.log"), "new app log\n");
  write(path.join(paths.newDir, "mcp.json"), '{"servers":{"kept":{}}}');
  return { input, paths, project, codeRoot };
}

function secretStores(legacyValues: Record<string, string>) {
  return { legacy: createMemorySecretStore(legacyValues), current: createMemorySecretStore() };
}

describe("takeOverCodiqInstall", () => {
  it("copies the old install, fixes stored paths and leaves the old data as it was", async () => {
    const { input, paths, project, codeRoot } = await legacyInstall();
    const stores = secretStores({ "mcp-oauth-data-key": "c2VhbGVk", unrelated: "x" });
    const result = await takeOverCodiqInstall({ ...input, secretStores: stores });
    expect(result).toEqual({ status: "taken-over", problems: [] });

    const newProject = path.join(paths.newDir, "Chat Projects", "garden-plan");
    expect(fs.existsSync(path.join(newProject, ".mokun", "settings.json"))).toBe(true);
    expect(fs.existsSync(path.join(newProject, ".codiq"))).toBe(false);
    expect(fs.existsSync(path.join(newProject, ".mokun-chat-project.json"))).toBe(true);
    expect(
      JSON.parse(fs.readFileSync(path.join(newProject, ".mokun", "settings.json"), "utf8"))
    ).toEqual({
      root: newProject
    });
    expect(fs.readFileSync(path.join(newProject, "board.html"), "utf8")).toBe(
      '<div data-mokun-board="1"><script id="mokun-whiteboard-data"></script></div>'
    );
    expect(
      fs.readFileSync(path.join(paths.newDir, "sessions", "s1.events.jsonl"), "utf8")
    ).toContain(path.join(newProject, ".mokun", "workplan.json"));

    const db = new DatabaseSync(path.join(paths.newDir, "sessions", "sessions.db"));
    expect(
      db.prepare("SELECT workspace_root, record_json, turns FROM sessions WHERE id = 'a'").get()
    ).toEqual({
      workspace_root: newProject,
      record_json: JSON.stringify({ cwd: newProject }),
      turns: 3
    });
    db.close();

    const trust = JSON.parse(
      fs.readFileSync(path.join(paths.newDir, "mcp-project-trust.json"), "utf8")
    );
    expect(trust.blockedByWorkspace[workspaceTrustKey(fs.realpathSync(newProject))]).toEqual([
      "notes"
    ]);

    expect(fs.readFileSync(path.join(paths.newDir, "logs", "runtime.log"), "utf8")).toBe(
      "new app log\n"
    );
    expect(fs.readFileSync(path.join(paths.newDir, "mcp.json"), "utf8")).toBe(
      '{"servers":{"kept":{}}}'
    );
    expect(fs.readFileSync(path.join(paths.newHome, "models", "tiny.bin"), "utf8")).toBe("weights");
    expect(fs.existsSync(path.join(paths.newHome, "run"))).toBe(false);

    expect(fs.readFileSync(path.join(codeRoot, ".mokun", "workplan.json"), "utf8")).toBe(
      '{"steps":[]}'
    );
    expect(fs.existsSync(path.join(codeRoot, ".mokun", "worktrees"))).toBe(false);

    expect(await stores.current.get("mcp-oauth-data-key")).toBe("c2VhbGVk");
    expect(await stores.current.get("unrelated")).toBeUndefined();

    expect(fs.existsSync(path.join(project, ".codiq", "settings.json"))).toBe(true);
    expect(
      JSON.parse(fs.readFileSync(path.join(project, ".codiq", "settings.json"), "utf8"))
    ).toEqual({
      root: project
    });
    expect(fs.existsSync(path.join(codeRoot, ".codiq", "workplan.json"))).toBe(true);
  });

  it("runs once, also when two processes start together", async () => {
    const { input } = await legacyInstall();
    const results = await Promise.all([
      takeOverCodiqInstall({ ...input, secretStores: secretStores({}) }),
      takeOverCodiqInstall({ ...input, secretStores: secretStores({}) })
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["already-done", "taken-over"]);
    expect((await takeOverCodiqInstall({ ...input, secretStores: secretStores({}) })).status).toBe(
      "already-done"
    );
  });

  it("converges when a run was cut short before it marked itself done", async () => {
    const { input, paths } = await legacyInstall();
    await takeOverCodiqInstall({ ...input, secretStores: secretStores({}) });
    fs.rmSync(path.join(paths.newDir, "codiq-takeover.json"));
    expect((await takeOverCodiqInstall({ ...input, secretStores: secretStores({}) })).status).toBe(
      "taken-over"
    );
    const newProject = path.join(paths.newDir, "Chat Projects", "garden-plan");
    expect(fs.readdirSync(newProject).sort()).toEqual([
      ".mokun",
      ".mokun-chat-project.json",
      "board.html"
    ]);
  });

  it("does nothing on a machine that never had the old app", async () => {
    const homeDir = await makeTempDir("takeover-fresh-");
    const input = { platform: "linux" as const, homeDir, env: {} };
    expect(await takeOverCodiqInstall({ ...input, secretStores: secretStores({}) })).toEqual({
      status: "no-legacy",
      problems: []
    });
    expect(fs.existsSync(codiqTakeoverPaths(input).newDir)).toBe(false);
  });

  it("reports a step that fails and still marks the takeover done", async () => {
    const { input, paths } = await legacyInstall();
    const failing = {
      legacy: {
        ...createMemorySecretStore(),
        get: () => Promise.reject(new Error("keychain locked"))
      },
      current: createMemorySecretStore()
    };
    const result = await takeOverCodiqInstall({ ...input, secretStores: failing });
    expect(result.status).toBe("taken-over");
    expect(result.problems).toEqual(["secrets: keychain locked"]);
    expect(fs.existsSync(path.join(paths.newDir, "codiq-takeover.json"))).toBe(true);
  });
});
