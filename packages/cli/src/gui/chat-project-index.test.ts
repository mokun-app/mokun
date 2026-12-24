import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { CHAT_PROJECT_MANIFEST } from "@mokun/runtime";
import {
  attachChatProjectReadOnlyPath,
  createChatProject,
  listChatProjects,
  updateChatProject
} from "./chat-project-admin.js";
import {
  SHARED_CHAT_PROJECT_ID,
  chatWorkspaceDir,
  ensureChatProjectIndex,
  markChatProjectViewed,
  readChatProjectIndex,
  rebuildChatProjectIndex,
  removeChatProjectFromIndex
} from "./chat-project-index.js";

const dirs: string[] = [];

function tempConfig(): string {
  const dir = makeTempDirSync("mokun-project-index-");
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function indexFile(configDir: string): string {
  return path.join(configDir, "Chat Projects", "index.json");
}

function rawIndex(configDir: string): {
  projects: Array<Record<string, unknown>>;
  activeProjectId?: unknown;
} {
  return JSON.parse(readFileSync(indexFile(configDir), "utf-8"));
}

describe("chat project index", () => {
  it("stamps lastViewedAt without touching updatedAt; listings and later edits keep it", () => {
    const configDir = tempConfig();
    const created = createChatProject(configDir, { name: "Viewed" });
    const before = readChatProjectIndex(configDir).projects.find((p) => p.id === created.id)!;
    expect(markChatProjectViewed(configDir, "missing")).toBeUndefined();
    const stamped = markChatProjectViewed(configDir, created.id, 1_700_000_000_123);
    expect(stamped?.lastViewedAt).toBe(1_700_000_000_123);
    const after = readChatProjectIndex(configDir).projects.find((p) => p.id === created.id)!;
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(listChatProjects(configDir).find((p) => p.id === created.id)?.lastViewedAt).toBe(
      1_700_000_000_123
    );
    // Never viewed: no field on the row.
    expect(
      listChatProjects(configDir).find((p) => p.id === SHARED_CHAT_PROJECT_ID)
    ).not.toHaveProperty("lastViewedAt");
    updateChatProject(configDir, { id: created.id, name: "Renamed" });
    expect(listChatProjects(configDir).find((p) => p.id === created.id)?.lastViewedAt).toBe(
      1_700_000_000_123
    );
  });

  it("creates the shared chat space once and keeps it on this install's Chat Workspace", () => {
    const configDir = tempConfig();
    ensureChatProjectIndex(configDir);
    const shared = readChatProjectIndex(configDir).projects.find(
      (p) => p.id === SHARED_CHAT_PROJECT_ID
    );
    expect(shared?.rootPath).toBe(chatWorkspaceDir(configDir));
    expect(existsSync(chatWorkspaceDir(configDir))).toBe(true);

    // A restored index with a foreign path or an older name is corrected.
    const index = rawIndex(configDir);
    index.projects[0]!.rootPath = "/Users/someone-else/Chat Workspace";
    index.projects[0]!.name = "An older name";
    writeFileSync(indexFile(configDir), JSON.stringify(index));
    ensureChatProjectIndex(configDir);
    expect(readChatProjectIndex(configDir).projects).toHaveLength(1);
    expect(readChatProjectIndex(configDir).projects[0]).toMatchObject({
      name: "Mokun Chat",
      rootPath: chatWorkspaceDir(configDir)
    });
  });

  it("preserves the legacy activeProjectId written by older Mac builds", () => {
    const configDir = tempConfig();
    mkdirSync(path.dirname(indexFile(configDir)), { recursive: true });
    writeFileSync(
      indexFile(configDir),
      JSON.stringify({ schemaVersion: 4, activeProjectId: "x", projects: [] })
    );
    createChatProject(configDir, { name: "Alpha" });
    expect(rawIndex(configDir).activeProjectId).toBe("x");
  });

  it("quarantines a corrupt index and rebuilds it from manifests instead of overwriting it", () => {
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, { name: "Alpha" });
    writeFileSync(indexFile(configDir), "{ not json");

    createChatProject(configDir, { name: "Beta" });

    const ids = readChatProjectIndex(configDir).projects.map((p) => p.id);
    expect(ids).toContain(alpha.id);
    expect(ids).toContain(SHARED_CHAT_PROJECT_ID);
    expect(ids).toHaveLength(3);
    const backups = readdirSync(path.dirname(indexFile(configDir))).filter((f) =>
      f.startsWith("index.json.corrupt-")
    );
    expect(backups).toHaveLength(1);
  });

  it("does not take grants from a model-writable manifest on index recovery", () => {
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, { name: "Alpha" });
    const manifestPath = path.join(alpha.workspaceRoot, CHAT_PROJECT_MANIFEST);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    manifest.readOnlyPaths = [{ path: "/Users/someone/Documents" }];
    manifest.memoryLinks = ["other-project"];
    manifest.pendingBriefFiles = ["/etc/hosts"];
    manifest.instructions = "Answer briefly.";
    writeFileSync(manifestPath, JSON.stringify(manifest));

    rmSync(indexFile(configDir));
    rebuildChatProjectIndex(configDir);

    const recovered = readChatProjectIndex(configDir).projects.find((p) => p.id === alpha.id);
    expect(recovered?.instructions).toBe("Answer briefly.");
    expect(recovered?.readOnlyPaths).toEqual([]);
    expect(recovered?.memoryLinks ?? []).toEqual([]);
    expect(recovered?.pendingBriefFiles ?? null).toBeNull();
  });

  it("keeps the design, pending brief and view stamp through a rebuild and a rename", () => {
    vi.stubEnv("MOKUN_DESIGN_PACK_DIR", tempConfig());
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, {
      name: "Alpha",
      design: { outputType: "app_mockup" },
      brief: "Calm onboarding"
    });
    markChatProjectViewed(configDir, alpha.id, 1_700_000_000_000);

    const expected = {
      name: "Alpha 2",
      design: { outputType: "app_mockup" },
      pendingBrief: "Calm onboarding"
    };
    // A deleted index is rebuilt from the manifests.
    rmSync(indexFile(configDir));
    rebuildChatProjectIndex(configDir);
    updateChatProject(configDir, { id: alpha.id, name: "Alpha 2" });
    expect(readChatProjectIndex(configDir).projects.find((p) => p.id === alpha.id)).toMatchObject(
      expected
    );

    // A corrupt one is moved aside by the next write, which finds the project by its manifest.
    writeFileSync(indexFile(configDir), "{ not json");
    updateChatProject(configDir, { id: alpha.id, name: "Alpha 2", pinned: true });
    expect(readChatProjectIndex(configDir).projects.find((p) => p.id === alpha.id)).toMatchObject(
      expected
    );
  });

  it("reads agent-written instructions and documents from the manifest", () => {
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, { name: "Alpha" });
    const manifestPath = path.join(alpha.workspaceRoot, CHAT_PROJECT_MANIFEST);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    manifest.instructions = "Answer in German.";
    manifest.documents = [{ id: "d1", name: "notes.md", storedPath: "documents/notes.md" }];
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const record = readChatProjectIndex(configDir).projects.find((p) => p.id === alpha.id);
    expect(record?.instructions).toBe("Answer in German.");
    expect(record?.documents).toHaveLength(1);

    // A GUI edit of another field keeps the agent's instructions.
    updateChatProject(configDir, { id: alpha.id, name: "Alpha 2" });
    const saved = JSON.parse(readFileSync(manifestPath, "utf-8"));
    expect(saved.instructions).toBe("Answer in German.");
    expect(saved.name).toBe("Alpha 2");
  });

  it("gives read-only paths the id and createdAt every client keys on", () => {
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, { name: "Alpha" });
    const result = attachChatProjectReadOnlyPath(configDir, alpha.id, configDir);
    expect(result.success).toBe(true);
    const entry = readChatProjectIndex(configDir).projects.find((p) => p.id === alpha.id)
      ?.readOnlyPaths[0] as Record<string, unknown>;
    expect(typeof entry.id).toBe("string");
    expect(typeof entry.createdAt).toBe("number");
    expect(entry.enabled).toBe(true);
  });

  it("rebuilds from manifests and keeps the shared chat space", () => {
    const configDir = tempConfig();
    createChatProject(configDir, { name: "Alpha" });
    createChatProject(configDir, { name: "Beta" });
    rmSync(indexFile(configDir));

    expect(rebuildChatProjectIndex(configDir)).toBe(3);
    expect(readChatProjectIndex(configDir).projects.map((p) => p.id)).toContain(
      SHARED_CHAT_PROJECT_ID
    );
  });

  it("removes a deleted project and every memory link to it", () => {
    const configDir = tempConfig();
    const alpha = createChatProject(configDir, { name: "Alpha" });
    const beta = createChatProject(configDir, { name: "Beta" });
    updateChatProject(configDir, { id: beta.id, memoryLinks: [alpha.id] });

    removeChatProjectFromIndex(configDir, alpha.id);

    const projects = readChatProjectIndex(configDir).projects;
    expect(projects.map((p) => p.id)).not.toContain(alpha.id);
    expect(projects.find((p) => p.id === beta.id)?.memoryLinks ?? null).toBeNull();
    const betaManifest = JSON.parse(
      readFileSync(path.join(beta.workspaceRoot, CHAT_PROJECT_MANIFEST), "utf-8")
    );
    expect(betaManifest.memoryLinks ?? null).toBeNull();
  });
});
