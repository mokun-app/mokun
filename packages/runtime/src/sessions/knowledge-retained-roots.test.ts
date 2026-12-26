import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { defaultSettings } from "../settings/default-settings.js";
import { saveSession } from "./session-store.js";
import { createChatProject } from "../projects/chat-project-admin.js";
import { attachChatProjectReadOnlyPath } from "../projects/chat-project-read-only-paths.js";
import { retainedKnowledgeRoots } from "./knowledge-retained-roots.js";

let configDir: string;

beforeEach(() => {
  vi.stubEnv("HOME", makeTempDirSync("mokun-retained-home-"));
  configDir = makeTempDirSync("mokun-retained-config-");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function folder(name: string): string {
  const dir = path.join(makeTempDirSync("mokun-retained-data-"), name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "notes.md"), "ledger\n");
  return dir;
}

describe("retainedKnowledgeRoots", () => {
  it("returns null while the project index cannot be read", () => {
    expect(retainedKnowledgeRoots(configDir, [])).toBeNull();
  });

  it("collects project roots, read-only paths, stored chat folders and live sources", () => {
    const project = createChatProject(configDir, { name: "Quarterly" });
    const attached = folder("attached");
    expect(attachChatProjectReadOnlyPath(configDir, project.id, attached).success).toBe(true);
    const chatFolder = folder("chat-folder");
    saveSession(
      "chat-1",
      { messages: [{ role: "user", text: "hi", createdAt: 1 }], workingFolder: chatFolder },
      defaultSettings
    );
    const live = folder("live");

    const roots = retainedKnowledgeRoots(configDir, [{ path: live, kind: "read-only" }]);
    expect(roots).toEqual(
      expect.arrayContaining([project.workspaceRoot, attached, chatFolder, live])
    );
  });

  it("drops a folder no project, chat or live source refers to", () => {
    createChatProject(configDir, { name: "Quarterly" });
    const stray = folder("stray");
    expect(retainedKnowledgeRoots(configDir, [])).not.toContain(stray);
  });
});
