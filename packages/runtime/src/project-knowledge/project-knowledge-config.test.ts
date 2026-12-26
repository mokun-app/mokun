import path from "node:path";

import { defaultSettings } from "../settings/default-settings.js";
import { describe, expect, it } from "vitest";

import {
  buildProjectKnowledgeConfig,
  knowledgeDocumentCacheDir,
  projectRerankerOf
} from "./project-knowledge-config.js";

describe("buildProjectKnowledgeConfig reranker", () => {
  it("uses the bundled reranker when the project switch is on", () => {
    const config = buildProjectKnowledgeConfig({
      ...defaultSettings,
      projectRerankerEnabled: true
    });
    expect(config.reranker).toEqual({ kind: "local" });
  });

  it("has no reranker while the project switch is off", () => {
    expect(
      buildProjectKnowledgeConfig({ ...defaultSettings, projectRerankerEnabled: false }).reranker
    ).toBeUndefined();
  });

  it("loads no model at all while the on-device models switch is off", () => {
    const config = buildProjectKnowledgeConfig({
      ...defaultSettings,
      semanticMemoryEnabled: false,
      projectRerankerEnabled: true
    });
    expect(config).toEqual({ embeddingsEnabled: false, folderRerank: false });
  });
});

describe("buildProjectKnowledgeConfig for a shared chat index", () => {
  it("leaves the reranker to each search, which resolves it from its own project", () => {
    const enabled = { ...defaultSettings, projectRerankerEnabled: true };
    expect(buildProjectKnowledgeConfig(enabled, { perSearchReranker: true })).toEqual({
      embeddingsEnabled: true,
      folderRerank: true
    });
    expect(projectRerankerOf(enabled)).toEqual({ kind: "local" });
    expect(projectRerankerOf({ ...enabled, projectRerankerEnabled: false })).toBeNull();
    expect(projectRerankerOf({ ...enabled, projectKnowledgeEnabled: false })).toBeNull();
  });

  it("keeps the on-device models loaded while another project wants search", () => {
    const processOff = { ...defaultSettings, projectKnowledgeEnabled: false };
    expect(buildProjectKnowledgeConfig(processOff).embeddingsEnabled).toBe(false);
    expect(
      buildProjectKnowledgeConfig(processOff, { knowledgeWanted: true }).embeddingsEnabled
    ).toBe(true);
  });
});

describe("knowledgeDocumentCacheDir", () => {
  it("keeps extracted documents in a folder of the config dir", () => {
    const configDir = path.join(path.sep, "srv", "mokun-config");
    expect(knowledgeDocumentCacheDir(configDir)).toBe(path.join(configDir, "document-cache"));
  });
});
