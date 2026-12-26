import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { defaultSettings } from "./default-settings.js";
import {
  loadProjectSettings,
  loadStoredProjectScopedSettings,
  projectSettingsStamp,
  saveProjectScopedSettingsOrThrow,
  saveProjectSettings
} from "./settings-persistence.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

const configDir = makeTempDirSync("mokun-settings-config-");

describe("settings persistence", () => {
  it("saves project settings and reloads them after a restart", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-");

    saveProjectSettings(
      workspaceRoot,
      {
        ...defaultSettings,
        allowedCommands: ["git", "npm", "npx"],
        maxContextTokens: 229_000,
        providerApiKey: "secret"
      },
      configDir
    );

    const reloaded = loadProjectSettings(workspaceRoot, configDir);

    expect(reloaded.allowedCommands).toEqual(["git", "npm", "npx"]);
    expect(reloaded.maxContextTokens).toBe(229_000);
    expect(reloaded.providerApiKey).toBe(defaultSettings.providerApiKey);
  });

  it("keeps a stored explicit thinking mode and defaults a file without one", async () => {
    const explicit = await makeTempDir("mokun-settings-mode-");
    await mkdir(path.join(explicit, ".mokun"), { recursive: true });
    await writeFile(
      path.join(explicit, ".mokun", "settings.json"),
      JSON.stringify({ chatThinkingMode: "fast" }),
      "utf8"
    );
    expect(loadProjectSettings(explicit, configDir).chatThinkingMode).toBe("fast");

    const bare = await makeTempDir("mokun-settings-mode-bare-");
    await mkdir(path.join(bare, ".mokun"), { recursive: true });
    await writeFile(
      path.join(bare, ".mokun", "settings.json"),
      JSON.stringify({ maxContextMessages: 40 }),
      "utf8"
    );
    expect(loadProjectSettings(bare, configDir).chatThinkingMode).toBe(
      defaultSettings.chatThinkingMode
    );
  });

  it("drops removed keys from a stored file on the next save", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-removed-");
    const file = path.join(workspaceRoot, ".mokun", "settings.json");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(
      file,
      JSON.stringify({
        maxImagesPerMessage: 5,
        attachedImages: ["a.png"],
        chatQualityVersion: 2,
        maxContextMessages: 40
      }),
      "utf8"
    );
    const loaded = loadProjectSettings(workspaceRoot, configDir) as unknown as Record<
      string,
      unknown
    >;
    expect(loaded.maxContextMessages).toBe(40);
    for (const key of ["maxImagesPerMessage", "attachedImages", "chatQualityVersion"]) {
      expect(key in loaded).toBe(false);
    }

    saveProjectSettings(workspaceRoot, loaded as never, configDir);
    const onDisk = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    expect(onDisk).toEqual({ maxContextMessages: 40 });
  });

  it("drops retired overnightMode keys so they are not re-persisted", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-overnight-");
    await mkdir(path.join(workspaceRoot, ".mokun"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, ".mokun", "settings.json"),
      JSON.stringify({ overnightMode: true, overnightModeVersion: 1, maxContextMessages: 40 }),
      "utf8"
    );
    const migrated = loadProjectSettings(workspaceRoot, configDir);
    expect(migrated.maxContextMessages).toBe(40);
    expect(Object.prototype.hasOwnProperty.call(migrated, "overnightMode")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(migrated, "overnightModeVersion")).toBe(false);

    saveProjectSettings(workspaceRoot, migrated, configDir);
    const onDisk = JSON.parse(
      await (
        await import("node:fs/promises")
      ).readFile(path.join(workspaceRoot, ".mokun", "settings.json"), "utf8")
    ) as Record<string, unknown>;
    expect(onDisk.overnightMode).toBeUndefined();
    expect(onDisk.overnightModeVersion).toBeUndefined();
  });

  it("loads a project file that still carries the soul keys, without a warning", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-soul-");
    await mkdir(path.join(workspaceRoot, ".mokun"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, ".mokun", "settings.json"),
      JSON.stringify({ soulEnabled: false, soulIntensity: "full", maxContextMessages: 40 }),
      "utf8"
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const loaded = loadProjectSettings(workspaceRoot, configDir);
      expect(loaded.maxContextMessages).toBe(40);
      expect(loaded).not.toHaveProperty("soulEnabled");
      expect(loaded).not.toHaveProperty("soulIntensity");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps a project's own disable lists across a full save with stale settings", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-disabled-");
    saveProjectScopedSettingsOrThrow(
      workspaceRoot,
      { projectDisabledMcpServers: ["notes"], projectDisabledSkills: ["checklist"] },
      configDir
    );
    expect(loadStoredProjectScopedSettings(workspaceRoot, configDir)).toEqual({
      projectDisabledMcpServers: ["notes"],
      projectDisabledSkills: ["checklist"]
    });

    saveProjectSettings(
      workspaceRoot,
      { ...defaultSettings, projectDisabledMcpServers: ["stale"], maxContextTokens: 123_000 },
      configDir
    );

    expect(loadStoredProjectScopedSettings(workspaceRoot, configDir)).toEqual({
      projectDisabledMcpServers: ["notes"],
      projectDisabledSkills: ["checklist"]
    });
    expect(loadProjectSettings(workspaceRoot, configDir).maxContextTokens).toBe(123_000);
  });

  it("drops the standing MCP pin list a project file still carries", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-pins-");
    await mkdir(path.join(workspaceRoot, ".mokun"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, ".mokun", "settings.json"),
      JSON.stringify({ chatMcpServers: ["notes"], maxContextMessages: 40 }),
      "utf8"
    );
    const loaded = loadProjectSettings(workspaceRoot, configDir);
    expect(loaded.maxContextMessages).toBe(40);
    expect(loaded).not.toHaveProperty("chatMcpServers");
  });

  it("drops the removed agent modes, role models and sub-agent settings", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-roles-");
    await mkdir(path.join(workspaceRoot, ".mokun"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, ".mokun", "settings.json"),
      JSON.stringify({
        agentMode: "router",
        coderModel: "qwen-e2e",
        coderProvider: "custom",
        routerModel: "r",
        plannerModel: "p",
        visionModel: "v",
        visionProvider: "ollama",
        memoryExtractionModel: "m",
        projectRerankerModel: "rr",
        subAgentsEnabled: true,
        subAgentModel: "sa",
        subAgentProvider: "openrouter",
        maxConcurrentSubAgents: 3
      }),
      "utf8"
    );
    const migrated = loadProjectSettings(workspaceRoot, configDir) as unknown as Record<
      string,
      unknown
    >;
    for (const key of [
      "agentMode",
      "coderModel",
      "coderProvider",
      "routerModel",
      "plannerModel",
      "visionModel",
      "visionProvider",
      "memoryExtractionModel",
      "projectRerankerModel",
      "subAgentsEnabled",
      "subAgentModel",
      "subAgentProvider",
      "maxConcurrentSubAgents"
    ]) {
      expect(Object.prototype.hasOwnProperty.call(migrated, key)).toBe(false);
    }
  });

  describe("tracked project file", () => {
    const filePath = (root: string) => path.join(root, ".mokun", "settings.json");

    it("writes only values that differ from the defaults", async () => {
      const root = await makeTempDir("mokun-settings-min-");
      saveProjectSettings(
        root,
        { ...defaultSettings, maxTurns: 17, providerApiKey: "secret" },
        configDir
      );
      const written = JSON.parse(await readFile(filePath(root), "utf8")) as Record<string, unknown>;
      expect(written.maxTurns).toBe(17);
      expect(written.providerApiKey).toBe("");
      expect(written).not.toHaveProperty("anthropicApiKey");
      expect(JSON.stringify(written)).not.toContain("secret");
      expect(Object.keys(written).length).toBeLessThan(5);
      expect(loadProjectSettings(root, configDir).maxTurns).toBe(17);
    });

    it("keeps the stored key order and skips a save that changes nothing", async () => {
      const root = await makeTempDir("mokun-settings-order-");
      await mkdir(path.join(root, ".mokun"), { recursive: true });
      const stored = '{\n  "maxTurns": 12,\n  "projectKnowledgeEnabled": false\n}\n';
      await writeFile(filePath(root), stored, "utf8");
      const before = await stat(filePath(root));

      saveProjectSettings(root, { ...loadProjectSettings(root, configDir) }, configDir);
      expect(await readFile(filePath(root), "utf8")).toBe(stored);
      expect((await stat(filePath(root))).mtimeMs).toBe(before.mtimeMs);

      saveProjectSettings(
        root,
        { ...loadProjectSettings(root, configDir), maxTurns: 13 },
        configDir
      );
      const written = JSON.parse(await readFile(filePath(root), "utf8")) as Record<string, unknown>;
      expect(Object.keys(written).slice(0, 2)).toEqual(["maxTurns", "projectKnowledgeEnabled"]);
      expect(written.maxTurns).toBe(13);
    });
  });
});

describe("project-scoped settings", () => {
  const file = (root: string): string => path.join(root, ".mokun", "settings.json");

  it("reads only the scoped keys a file stores, none when it has no file", async () => {
    const root = await makeTempDir("mokun-scoped-read-");
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({});
    expect(projectSettingsStamp(root)).toBe("-");

    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(
      file(root),
      JSON.stringify({
        projectKnowledgeEnabled: false,
        maxTurns: 9,
        projectRerankerEnabled: false
      }),
      "utf8"
    );
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({
      projectKnowledgeEnabled: false,
      projectRerankerEnabled: false
    });
    expect(projectSettingsStamp(root)).not.toBe("-");
  });

  it("stores a value equal to the default so the project stops inheriting", async () => {
    const root = await makeTempDir("mokun-scoped-default-");
    saveProjectScopedSettingsOrThrow(root, { mcpEnabled: true, maxTurns: 3 }, configDir);
    const written = JSON.parse(await readFile(file(root), "utf8")) as Record<string, unknown>;
    expect(written).toEqual({ mcpEnabled: true });
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({ mcpEnabled: true });
  });

  it("seals a deviating consent value and keeps the file's other keys", async () => {
    const root = await makeTempDir("mokun-scoped-seal-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(file(root), JSON.stringify({ maxTurns: 12 }), "utf8");

    saveProjectScopedSettingsOrThrow(root, { autoMemoryEnabled: false }, configDir);
    expect(JSON.parse(await readFile(file(root), "utf8"))).toEqual({
      maxTurns: 12,
      autoMemoryEnabled: false
    });
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({ autoMemoryEnabled: false });

    // The same value arriving without Mokun's seal (a cloned repo) is not admitted.
    const clone = await makeTempDir("mokun-scoped-clone-");
    await mkdir(path.join(clone, ".mokun"), { recursive: true });
    await writeFile(file(clone), JSON.stringify({ autoMemoryEnabled: false }), "utf8");
    expect(loadStoredProjectScopedSettings(clone, configDir)).toEqual({});
  });
});

describe("credential-store keys in a project file", () => {
  it("removes a flattened provider key that an older build left in the file on the next save", async () => {
    const workspaceRoot = await makeTempDir("mokun-settings-leak-");
    await mkdir(path.join(workspaceRoot, ".mokun"), { recursive: true });
    const file = path.join(workspaceRoot, ".mokun", "settings.json");
    await writeFile(
      file,
      JSON.stringify({ themeId: "system", "customProviderApiKey:slot-a": "sk-invented-left-over" })
    );
    const loaded = loadProjectSettings(workspaceRoot, configDir);
    saveProjectSettings(
      workspaceRoot,
      { ...loaded, "customProviderApiKey:slot-a": "sk-invented-left-over" } as typeof loaded,
      configDir
    );
    expect(await readFile(file, "utf8")).not.toContain("sk-invented");
  });
});
