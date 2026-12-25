// Code mode: a workspace reads its own memories only, plus the workspaces its
// `.mokun/settings.json` links read-only.
import fs from "node:fs";
import path from "node:path";
import { defaultSettings, type AppSettings } from "@mokun/runtime";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { hashWorkspace } from "@mokun/runtime";
import { ProjectContexts, projectMemoryHashes, projectMemoryScope } from "./project-context.js";

function bootCodeWorkspace(memoryLinks?: string[]) {
  const base = makeTempDirSync("mokun-code-memory-links-");
  const own = path.join(base, "own-app");
  const other = path.join(base, "other-app");
  fs.mkdirSync(own);
  fs.mkdirSync(other);
  const host = {
    configDir: path.join(base, "config"),
    isChatMode: false,
    settings: { ...defaultSettings, ...(memoryLinks ? { memoryLinks } : {}) } as AppSettings
  };
  return { host, own, other, projects: new ProjectContexts(host, own) };
}

describe("code workspace memory scope", () => {
  it("reads only its own workspace without a link", () => {
    const { projects, own } = bootCodeWorkspace();
    expect(projectMemoryHashes(projects.get(own))).toEqual([hashWorkspace(own)]);
  });

  it("adds a linked workspace read-only, with its name as provenance", async () => {
    const { host, projects, own, other } = bootCodeWorkspace([]);
    const project = projects.get(own);
    expect(projectMemoryHashes(project)).toEqual([hashWorkspace(own)]);

    host.settings = { ...defaultSettings, memoryLinks: [other] };
    await projects.refresh(own);

    const scope = projectMemoryScope({ isChatMode: false, settings: defaultSettings }, project);
    expect(scope.workspaceHash).toBe(hashWorkspace(own));
    expect(scope.workspaceHashes).toContain(hashWorkspace(other));
    expect(scope.workspaceLabels[hashWorkspace(other)]).toBe("other-app");
  });
});
