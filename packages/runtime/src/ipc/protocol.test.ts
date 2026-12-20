import { describe, expect, it } from "vitest";

import { assertIpcMethodParams } from "./protocol.js";

describe("audited IPC parameter contracts", () => {
  const valid: Array<[string, unknown]> = [
    ["installSkill", { path: "/tmp/skill", scope: "project" }],
    ["getSkill", { id: "skill" }],
    ["listSkillFiles", { id: "skill" }],
    ["readSkillFile", { id: "skill", relativePath: "SKILL.md" }],
    ["exportSkill", { id: "skill" }],
    ["deleteSkill", { id: "skill" }],
    [
      "setSkillEnabled",
      { id: "skill", enabled: false, workspaceRoot: "/tmp/project", scope: "project" }
    ],
    [
      "toggleMcpServer",
      { name: "docs", enabled: false, workspaceRoot: "/tmp/p", scope: "project" }
    ],
    ["installFromRegistry", { namespace: "openai", slug: "skill", acknowledgedRisks: false }],
    ["listMemories", { search: "term", maxResults: 10 }],
    ["deleteMemory", { id: "memory", hard: false }],
    ["deleteProject", { workspaceRoot: "/tmp/project", projectId: "project" }],
    ["listWorkspaceFiles", { path: "src", depth: 2, includeHidden: true }],
    ["listWorkspaceFiles", {}],
    ["listWorkspaceFiles", { root: "working-folder" }],
    ["readWorkspaceFile", { path: "a.md", root: "workspace" }],
    ["searchWorkspaceFiles", { query: "a", root: "working-folder" }],
    ["workspaceFileOperation", { op: "delete", path: "a.md", root: "working-folder" }],
    ["readWorkspaceFile", { path: "src/a.ts", maxBytes: 1024 }],
    ["readWorkspaceFile", { path: "logo.png", encoding: "base64" }],
    ["searchWorkspaceFiles", { query: "app", limit: 20 }],
    ["searchWorkspaceFiles", { query: "" }],
    ["workspaceFileOperation", { op: "createFile", path: "src/new.ts", content: "" }],
    ["workspaceFileOperation", { op: "rename", path: "a.ts", newPath: "b.ts" }],
    ["workspaceFileOperation", { op: "delete", path: "a.ts" }],
    ["previewClaudePlugin", { url: "https://github.com/acme/kit" }],
    ["installClaudePlugin", { url: "acme/kit", expectedDigest: "abc" }],
    ["exportSetupBundle", { destinationPath: "/tmp/a.mokun-setup", selection: { hooks: true } }],
    ["exportSetupBundle", { selection: { skills: ["a"] } }],
    ["previewSetupBundle", { archivePath: "/tmp/a.mokun-setup" }],
    ["importSetupBundle", { archivePath: "/tmp/a.mokun-setup", expectedDigest: "abc" }],
    ["trustMcpProjectServer", { name: "docs", launchDigest: "abc" }]
  ];

  it.each(valid)("accepts %s", (method, params) => {
    expect(() => assertIpcMethodParams(method, params)).not.toThrow();
  });

  it.each([
    ["installSkill", { path: "/tmp/skill", scope: "machine" }],
    ["getSkill", {}],
    ["listSkillFiles", null],
    ["readSkillFile", { id: "skill", relativePath: 7 }],
    ["exportSkill", { id: "skill", destinationPath: false }],
    ["deleteSkill", { id: 4 }],
    ["setSkillEnabled", { id: "skill", enabled: false, workspaceRoot: "/tmp/p", scope: "global" }],
    ["setSkillEnabled", { id: "skill", enabled: false, scope: "project" }],
    ["toggleMcpServer", { name: "docs", enabled: false, scope: "machine" }],
    ["installFromRegistry", { namespace: "openai", slug: "skill", acknowledgedRisks: "yes" }],
    ["listMemories", { maxResults: "10" }],
    ["deleteMemory", { id: "memory", hard: "false" }],
    ["deleteProject", { workspaceRoot: "/tmp/project", projectId: 7 }],
    ["listWorkspaceFiles", { depth: "deep" }],
    ["listWorkspaceFiles", { includeHidden: "yes" }],
    ["listWorkspaceFiles", { root: "/Users/me/Documents" }],
    ["readWorkspaceFile", { path: "a.md", root: "elsewhere" }],
    ["searchWorkspaceFiles", { query: "a", root: 1 }],
    ["workspaceFileOperation", { op: "delete", path: "a.md", root: "~" }],
    ["readWorkspaceFile", {}],
    ["readWorkspaceFile", { path: "a.ts", maxBytes: 1.5 }],
    ["readWorkspaceFile", { path: "a.ts", encoding: "hex" }],
    ["searchWorkspaceFiles", {}],
    ["searchWorkspaceFiles", { query: "a", limit: "10" }],
    ["workspaceFileOperation", { op: "chmod", path: "a.ts" }],
    ["workspaceFileOperation", { op: "delete", path: "" }],
    ["workspaceFileOperation", { op: "rename", path: "a.ts" }],
    ["workspaceFileOperation", { op: "createFile", path: "a.ts", content: 7 }],
    ["previewClaudePlugin", {}],
    ["installClaudePlugin", { url: "acme/kit" }],
    ["exportSetupBundle", { destinationPath: "/tmp/a.mokun-setup" }],
    ["exportSetupBundle", { destinationPath: "", selection: {} }],
    ["previewSetupBundle", { archivePath: "" }],
    ["importSetupBundle", { archivePath: "/tmp/a.mokun-setup" }],
    ["trustMcpProjectServer", { name: "docs" }]
  ] as Array<[string, unknown]>)(
    "rejects invalid %s params without a truthiness cast",
    (method, params) => {
      expect(() => assertIpcMethodParams(method, params)).toThrow();
    }
  );
});

describe("attach parameter contract", () => {
  const methods = ["attach"] as const;

  it.each(methods)("%s accepts exactly one of path or data", (method) => {
    expect(() => assertIpcMethodParams(method, { path: "/tmp/a.pdf" })).not.toThrow();
    expect(() =>
      assertIpcMethodParams(method, { data: "aGVsbG8=", filename: "a.txt" })
    ).not.toThrow();
  });

  it.each(methods)("%s rejects both path and data", (method) => {
    expect(() => assertIpcMethodParams(method, { path: "/tmp/a.pdf", data: "aGVsbG8=" })).toThrow(
      /exactly one of path or data/
    );
  });

  it.each(methods)("%s rejects neither path nor data (and blank values)", (method) => {
    expect(() => assertIpcMethodParams(method, {})).toThrow(/exactly one of path or data/);
    expect(() => assertIpcMethodParams(method, { path: "   ", data: "" })).toThrow(
      /exactly one of path or data/
    );
  });

  it.each(methods)("%s rejects a non-string filename", (method) => {
    expect(() => assertIpcMethodParams(method, { data: "aGVsbG8=", filename: 42 })).toThrow(
      /filename must be a string/
    );
  });

  it("rejects non-object attach params", () => {
    expect(() => assertIpcMethodParams("attach", "path")).toThrow(/params must be an object/);
  });
});
