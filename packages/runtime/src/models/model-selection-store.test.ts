import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { getModelIdentityRefs, resetModelIdentityRefs } from "./model-identity.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";
import { ModelSelectionStore } from "./model-selection-store.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("ModelSelectionStore", () => {
  it("creates defaults when file does not exist", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const store = new ModelSelectionStore(
      path.join(tempDir, "model-settings.json"),
      "qwen-default"
    );

    const loaded = await store.load();

    expect(loaded.defaultModel).toBe("qwen-default");
    expect(loaded.roleOverrides).toEqual({ subagent: null });
  });

  it("keeps a corrupt file aside instead of overwriting it", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    await writeFile(filePath, '{"defaultModel": "mine", ', "utf8");
    const store = new ModelSelectionStore(filePath, "base-model");

    expect((await store.load()).defaultModel).toBe("base-model");
    await store.setDefaultModel("picked");

    const kept = (await readdir(tempDir)).filter((name) => name.includes(".corrupt-"));
    expect(kept).toHaveLength(1);
    await expect(readFile(path.join(tempDir, kept[0]!), "utf8")).resolves.toContain("mine");
    await expect(readFile(filePath, "utf8")).resolves.toContain("picked");
  });

  it("does not overwrite a file it could not read", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    await mkdir(filePath); // reading a directory fails with EISDIR, not ENOENT
    const store = new ModelSelectionStore(filePath, "base-model");

    await expect(store.setDefaultModel("picked")).rejects.toThrow(/not overwriting/);
    expect((await readdir(tempDir)).sort()).toEqual(["model-settings.json"]);
  });

  it("peekDefaultModel is the fallback before load and the persisted default after", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const store = new ModelSelectionStore(
      path.join(tempDir, "model-settings.json"),
      "qwen-default"
    );
    expect(store.peekDefaultModel()).toBe("qwen-default");
    await store.setDefaultModel("picked");
    expect(store.peekDefaultModel()).toBe("picked");
  });

  it("persists default and role overrides atomically", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    const store = new ModelSelectionStore(filePath, "base-model");

    await store.setDefaultModel("new-default");
    await store.setRoleOverride("subagent", "gpt-4o");

    const content = await readFile(filePath, "utf8");
    expect(content).toContain("new-default");
    expect(content).toContain("gpt-4o");

    const roleModel = await store.getModelForRole("subagent");
    expect(roleModel.modelId).toBe("gpt-4o");
    expect(roleModel.source).toBe("role");
  });

  it("handles concurrent default model writes without temp-file races", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    const store = new ModelSelectionStore(filePath, "base-model");

    await Promise.all(
      Array.from({ length: 20 }, (_, index) => store.setDefaultModel(`model-${index}`))
    );

    const content = await readFile(filePath, "utf8");
    expect(content).toContain("model-19");
  });

  it("serializes concurrent role override mutations", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    const store = new ModelSelectionStore(filePath, "base-model");

    await Promise.all([
      store.setRoleOverride("subagent", "first-model"),
      store.setDefaultModel("composer-pick"),
      store.setRoleOverride("subagent", "subagent-model")
    ]);

    expect((await store.getModelForRole("main")).modelId).toBe("composer-pick");
    expect((await store.getModelForRole("subagent")).modelId).toBe("subagent-model");
  });

  it("serves the composer pick for main and keeps role overrides across it", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const store = new ModelSelectionStore(path.join(tempDir, "model-settings.json"), "base");

    await store.setRoleOverride("subagent", "remote-subagent");
    await store.setDefaultModel("composer-pick");

    expect((await store.getModelForRole("main")).modelId).toBe("composer-pick");
    expect((await store.getModelForRole("subagent")).modelId).toBe("remote-subagent");
  });

  it("drops legacy router/planner/coder/vision overrides so they cannot shadow the main model", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    await (
      await import("node:fs/promises")
    ).writeFile(
      filePath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        selectedAt: 1,
        defaultModel: "composer-pick",
        roleOverrides: { router: "r", planner: "p", coder: "qwen-e2e", vision: "qwen-vl" }
      }),
      "utf8"
    );
    const store = new ModelSelectionStore(filePath, "base");

    expect((await store.load()).roleOverrides).toEqual({ subagent: null });
    expect((await store.getModelForRole("main")).modelId).toBe("composer-pick");
  });

  it("serves the session pick for main and every role without its own override", async () => {
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    const store = new ModelSelectionStore(filePath, "base-model");
    await store.setDefaultModel("app-default");
    await store.setRoleOverride("subagent", "tool-model");

    const main = await store.getModelForRole("main", "session-model");
    expect(main).toMatchObject({ modelId: "session-model", source: "session" });
    // A settings-owned role override beats the chat's pick ...
    expect(await store.getModelForRole("subagent", "session-model")).toMatchObject({
      modelId: "tool-model",
      source: "role"
    });
    // ... and without one it runs the session's model, not the app default.
    await store.setRoleOverride("subagent", null);
    expect(await store.getModelForRole("subagent", "session-model")).toMatchObject({
      modelId: "session-model",
      source: "session"
    });
    // No pick (blank or absent) → the app default.
    expect((await store.getModelForRole("main", "  ")).modelId).toBe("app-default");
    expect((await store.getModelForRole("main")).modelId).toBe("app-default");
  });

  it("does not treat another role's local model selection as an identity ref", async () => {
    resetModelIdentityRefs();
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const store = new ModelSelectionStore(path.join(tempDir, "model-settings.json"), "base-model");

    await store.setRoleOverride("subagent", "/models/Qwen3.6-35B-A3B-Q4_K_M.gguf");

    expect(getModelIdentityRefs()).toEqual({});
    expect(resolveModelRuntimeProfile("qwen-e2e").label).toBe("qwen-e2e");
  });

  it("publishes a served-id ref so a later bare profile resolve inherits the catalog row", async () => {
    resetModelIdentityRefs();
    const tempDir = await makeTempDir("mokun-model-selection-test-");
    const filePath = path.join(tempDir, "model-settings.json");
    const store = new ModelSelectionStore(filePath, "base-model");

    await store.setModelRef("qwen-e2e", "Qwen3.6-35B-A3B");

    expect(getModelIdentityRefs()).toEqual({ "qwen-e2e": "Qwen3.6-35B-A3B" });
    expect(resolveModelRuntimeProfile("qwen-e2e").label).toBe("Qwen3.6-35B-A3B");
    expect(resolveModelRuntimeProfile("qwen-e2e").toolLoopMaxTokens).toBe(65_536);

    const reloaded = new ModelSelectionStore(filePath, "base-model");
    await reloaded.load();
    expect(resolveModelRuntimeProfile("qwen-e2e").preferredEditFormat).toBe("replace");
    resetModelIdentityRefs();
  });
});
