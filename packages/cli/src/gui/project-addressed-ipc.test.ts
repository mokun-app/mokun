// A project page names the project it shows (`workspaceRoot`) instead of
// focusing one of its chats: a chat of project A stays focused while memory,
// knowledge facts and the summary refresh answer for B or the shared space.
import fs from "node:fs";
import path from "node:path";
import { defaultSettings, MemoryService, type AppSettings } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { workingFolderIpcDeps } from "./ipc-deps-project.js";
import { hashWorkspace } from "@mokun/runtime";
import {
  addressedProject,
  namedProject,
  namedProjectMemory,
  namedProjectRoot,
  ProjectContexts
} from "./project-context.js";
import { skillTargetRoot } from "./skill-projects.js";

let memory: MemoryService | undefined;
afterEach(() => memory?.close());

function boot() {
  const base = makeTempDirSync("mokun-addressed-");
  const configDir = path.join(base, "config");
  const shared = path.join(configDir, "Chat Workspace");
  const alpha = path.join(configDir, "Chat Projects", "Projects", "alpha");
  const beta = path.join(configDir, "Chat Projects", "Projects", "beta");
  for (const dir of [shared, alpha, beta]) fs.mkdirSync(dir, { recursive: true });
  memory = new MemoryService({ dbPath: path.join(base, "memory.db") });
  // A chat of alpha is focused; the host offers nothing that could open a scope.
  const allowed = {
    hasFocus: () => true,
    focused: { workspaceOverride: alpha },
    liveScopes: () => []
  };
  // Anything beyond reading the focus would open or touch a chat scope.
  const sessionHost = new Proxy(allowed as never as GuiRuntimeContext["sessionHost"], {
    get: (target, key) => {
      if (key in allowed) return Reflect.get(allowed, key);
      throw new Error(`session host used: ${String(key)}`);
    }
  });
  const host = {
    configDir,
    isChatMode: true,
    workspaceRoot: shared,
    settings: { ...defaultSettings } as AppSettings
  };
  const ctx = {
    configDir,
    isChatMode: true,
    workspaceRoot: shared,
    get settings() {
      return host.settings;
    },
    sessionHost,
    memoryService: memory,
    projects: new ProjectContexts(host, shared)
  };
  return {
    ctx: ctx as never as Parameters<typeof namedProject>[0] & typeof ctx,
    host,
    shared,
    alpha,
    beta
  };
}

describe("naming a project", () => {
  it("accepts a managed project and the shared space, nothing else", () => {
    const { ctx, shared, alpha, beta } = boot();
    expect(namedProjectRoot(ctx, beta)).toBe(beta);
    expect(namedProjectRoot(ctx, shared)).toBe(shared);
    expect(namedProjectRoot(ctx, path.join(shared, "..", "elsewhere"))).toBeUndefined();
    expect(namedProjectRoot(ctx, "")).toBeUndefined();
    expect(namedProjectRoot(ctx, undefined)).toBeUndefined();
    expect(namedProjectRoot({ ...ctx, isChatMode: false }, beta)).toBeUndefined();
    expect(addressedProject(ctx, beta).root).toBe(beta);
    expect(addressedProject(ctx, "/nowhere").root).toBe(alpha);
    expect(addressedProject(ctx).root).toBe(alpha);
  });

  it("builds a project no chat has opened without a chat scope, and keeps it", () => {
    const { ctx, beta } = boot();
    expect(ctx.projects.has(beta)).toBe(false);
    const project = namedProject(ctx, beta);
    expect(project?.root).toBe(beta);
    expect(ctx.projects.has(beta)).toBe(true);
    expect(namedProject(ctx, beta)).toBe(project);
  });

  it("lets the skill methods name the shared space too", () => {
    const { ctx, shared, beta } = boot();
    expect(skillTargetRoot(ctx as never, shared)).toBe(shared);
    expect(skillTargetRoot(ctx as never, beta)).toBe(beta);
  });
});

describe("memory of a named project", () => {
  it("carries the named project's scope hash and the shared service", () => {
    const { ctx, host, shared, beta } = boot();
    expect(namedProjectMemory(ctx, beta)).toEqual({
      memoryService: memory,
      workspaceHash: hashWorkspace(beta)
    });
    expect(namedProjectMemory(ctx, "/nowhere")).toBeUndefined();
    // The shared Chat Workspace has memory only after the user's opt-in.
    expect(namedProjectMemory(ctx, shared)).toMatchObject({
      memoryService: null,
      workspaceHash: hashWorkspace(shared)
    });
    host.settings = { ...host.settings, chatSpaceMemoryEnabled: true };
    expect(namedProjectMemory(ctx, shared)?.memoryService).toBe(memory);
  });

  it("is off for a design project", () => {
    const { ctx, beta } = boot();
    ctx.projects.get(beta).designProject = true;
    expect(namedProjectMemory(ctx, beta)?.memoryService).toBeNull();
  });
});

describe("knowledge facts of a named project", () => {
  it("reports the named project's folders and its own switch", async () => {
    const { ctx, alpha, beta } = boot();
    const sharedIndexSources = [{ path: "/all/of/them", kind: "code" as const }];
    const deps = workingFolderIpcDeps({
      ...ctx,
      projectKnowledgeFreshness: { sources: () => sharedIndexSources }
    } as never);
    await ctx.projects.ready(beta);
    ctx.projects.get(beta).chat = {
      knowledgeSources: [{ path: path.join(beta, "docs"), kind: "documents" }]
    } as never;

    expect(await deps.getProjectKnowledgeSources(beta)).toEqual([
      { path: path.join(beta, "docs"), kind: "documents" }
    ]);
    // Without a name, or with one that is none: the index's whole source set.
    expect(await deps.getProjectKnowledgeSources()).toEqual(sharedIndexSources);
    expect(await deps.getProjectKnowledgeSources("/nowhere")).toEqual(sharedIndexSources);

    fs.mkdirSync(path.join(alpha, ".mokun"), { recursive: true });
    fs.writeFileSync(
      path.join(alpha, ".mokun", "settings.json"),
      JSON.stringify({ projectKnowledgeEnabled: false })
    );
    expect(deps.getProjectKnowledgeEnabled(alpha)).toBe(false);
    expect(deps.getProjectKnowledgeEnabled(beta)).toBe(true);
    // An invalid name answers for the focused chat's project (alpha).
    expect(deps.getProjectKnowledgeEnabled("/nowhere")).toBe(false);
    expect(deps.getProjectKnowledgeEnabled()).toBe(false);
  });
});
