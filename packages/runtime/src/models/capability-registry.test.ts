import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CapabilityRegistry } from "./capability-registry.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";
import { parseLmStudioServingModels } from "./serving-model-discovery.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("CapabilityRegistry", () => {
  it("loads inferred capabilities and blocks non-vision models", () => {
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "qwen3.5-35b-a3b" }]);

    const gate = registry.gateVision("qwen3.5-35b-a3b");
    expect(gate.enabled).toBe(false);
  });

  it("recognizes Qwen3.6-35B-A3B as a 262K context MoE profile", () => {
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "Qwen/Qwen3.6-35B-A3B" }]);

    const capability = registry.get("Qwen/Qwen3.6-35B-A3B");
    expect(capability?.maxContextTokens).toBe(262144);
    expect(capability?.recommendedMaxPromptTokens).toBe(131072);
    expect(capability?.supportsStructuredOutput).toBe(true);
    expect(capability?.reasoningMode).toBe("thinking");
    expect(resolveModelRuntimeProfile("Qwen/Qwen3.6-35B-A3B").nonStreamingTools).toBe(false);
  });

  it("keeps Qwen3-Coder-30B-A3B non-thinking by default", () => {
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "Qwen/Qwen3-Coder-30B-A3B-Instruct" }]);

    const capability = registry.get("Qwen/Qwen3-Coder-30B-A3B-Instruct");
    expect(capability?.maxContextTokens).toBe(262144);
    expect(capability?.reasoningMode).toBe("non-thinking");
  });

  it("applies local overrides", async () => {
    const tempDir = await makeTempDir("mokun-capability-test-");
    const overridePath = path.join(tempDir, "model-capabilities.json");

    await writeFile(
      overridePath,
      JSON.stringify(
        {
          models: [
            {
              id: "qwen3.5-35b-a3b",
              supportsVision: true
            }
          ]
        },
        null,
        2
      ),
      "utf8"
    );

    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "qwen3.5-35b-a3b" }]);
    await registry.loadOverrides(overridePath);

    expect(registry.gateVision("qwen3.5-35b-a3b").enabled).toBe(true);
  });

  it("does not share probe results for the same alias across endpoints", async () => {
    const registry = new CapabilityRegistry();
    const first = { provider: "custom", endpointUrl: "http://localhost:1111/v1" };
    const second = { provider: "custom", endpointUrl: "http://localhost:2222/v1" };
    await registry.runProbes(
      ["alias"],
      { probeTools: async () => true, probeVision: async () => false },
      first
    );
    await registry.runProbes(
      ["alias"],
      { probeTools: async () => false, probeVision: async () => true },
      second
    );

    expect(registry.gateTools("alias", first).enabled).toBe(true);
    expect(registry.gateVision("alias", first).enabled).toBe(false);
    expect(registry.gateTools("alias", second).enabled).toBe(false);
    expect(registry.gateVision("alias", second).enabled).toBe(true);
  });

  it("uses exact native metadata carried by model discovery", () => {
    const serving = parseLmStudioServingModels(
      {
        models: [
          {
            key: "new-model",
            capabilities: { vision: true, trained_for_tool_use: true },
            loaded_instances: [{ id: "instance", config: { context_length: 48_000 } }]
          }
        ]
      },
      "new-model"
    )!;
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "new-model", serving }]);

    expect(registry.get("new-model")).toMatchObject({
      supportsVision: true,
      supportsTools: true,
      maxContextTokens: 48_000,
      recommendedMaxPromptTokens: 24_000
    });
  });
});
