import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { servedProjects } from "./agent-runs/agent-catalog.js";
import { agentDefinitionDirs } from "./agent-runs/agent-catalog-watch.js";
import {
  chatProjectSummary,
  createChatProject,
  listChatProjects,
  updateChatProject
} from "./chat-project-admin.js";
import { archivedProjectRoots } from "./chat-project-archive.js";
import {
  ensureChatProjectIndex,
  findChatProject,
  rebuildChatProjectIndex
} from "./chat-project-index.js";

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function configDir(): string {
  const dir = makeTempDirSync("mokun-archive-");
  dirs.push(dir);
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", dir);
  mkdirSync(path.join(dir, "Chat Workspace"), { recursive: true });
  ensureChatProjectIndex(dir);
  return dir;
}

describe("archiving a chat project", () => {
  it("round-trips: the record and the listing row carry the flag until it is cleared", () => {
    const dir = configDir();
    const project = createChatProject(dir, { name: "Garden" });
    expect(project).not.toHaveProperty("archived");

    const archived = updateChatProject(dir, { id: project.id, archived: true })!;
    expect(archived.archived).toBe(true);
    expect(findChatProject(dir, project.id)?.archivedAt).toBeGreaterThan(0);
    expect(listChatProjects(dir).find((row) => row.id === project.id)?.archived).toBe(true);
    expect(archivedProjectRoots(dir)).toEqual(new Set([path.resolve(project.workspaceRoot)]));
    // Archiving again keeps the first time; other edits leave the flag alone.
    const stamp = findChatProject(dir, project.id)?.archivedAt;
    updateChatProject(dir, { id: project.id, archived: true });
    updateChatProject(dir, { id: project.id, name: "Garden 2" });
    expect(findChatProject(dir, project.id)?.archivedAt).toBe(stamp);

    const restored = updateChatProject(dir, { id: project.id, archived: false })!;
    expect(restored).not.toHaveProperty("archived");
    expect(archivedProjectRoots(dir).size).toBe(0);
    expect(chatProjectSummary(findChatProject(dir, project.id)!)).not.toHaveProperty("archived");
  });

  it("survives an index rebuild from the manifests", () => {
    const dir = configDir();
    const project = createChatProject(dir, { name: "Garden" });
    updateChatProject(dir, { id: project.id, archived: true });
    rebuildChatProjectIndex(dir);
    expect(findChatProject(dir, project.id)?.archivedAt).toBeGreaterThan(0);
  });

  it("refuses the shared chat space and a design project", () => {
    const dir = configDir();
    const design = createChatProject(dir, { name: "Mock", design: { outputType: "deck" } });
    expect(() => updateChatProject(dir, { id: "default-chat", archived: true })).toThrow(
      /shared chat space/
    );
    expect(() => updateChatProject(dir, { id: design.id, archived: true })).toThrow(
      /design project/
    );
    expect(findChatProject(dir, design.id)?.archivedAt).toBeFalsy();
  });

  it("stops serving the project's agent triggers while archived and serves them again after", () => {
    const dir = configDir();
    const project = createChatProject(dir, { name: "Garden" });
    const host = {
      configDir: dir,
      workspaceRoot: path.join(dir, "Chat Workspace"),
      isChatMode: true
    };
    const agentsDir = path.join(project.workspaceRoot, ".mokun", "agents");
    const served = () => servedProjects(host).map((entry) => entry.projectId);
    const watched = () => agentDefinitionDirs(host).includes(agentsDir);

    expect(served()).toContain(project.id);
    expect(watched()).toBe(true);

    updateChatProject(dir, { id: project.id, archived: true });
    expect(served()).not.toContain(project.id);
    expect(served()).toContain("default-chat");
    expect(watched()).toBe(false);

    updateChatProject(dir, { id: project.id, archived: false });
    expect(served()).toContain(project.id);
    expect(watched()).toBe(true);
  });
});
