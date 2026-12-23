import { afterEach, describe, expect, it } from "vitest";

import { CapabilityRegistry } from "../models/capability-registry.js";
import {
  recordLearnedVisionServingUnavailable,
  resetLearnedVisionServingUnavailable
} from "../models/vision-serving-capability.js";
import { gateVisionModel } from "./vision-gating.js";

describe("gateVisionModel", () => {
  afterEach(() => {
    resetLearnedVisionServingUnavailable();
  });

  it("blocks text-only model", () => {
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "qwen3-coder-30b-a3b-instruct" }]);

    const result = gateVisionModel("qwen3-coder-30b-a3b-instruct", registry);
    expect(result.allowed).toBe(false);
  });

  it("allows an unknown model only after live vision evidence", async () => {
    const registry = new CapabilityRegistry();
    await registry.runProbes(["qwen-vl-max"], {
      probeTools: async () => false,
      probeVision: async () => true
    });

    const result = gateVisionModel("qwen-vl-max", registry);
    expect(result.allowed).toBe(true);
  });

  it("blocks a catalog-vision model after serving learned no mmproj", () => {
    const registry = new CapabilityRegistry();
    registry.loadFromModels([{ id: "Qwen/Qwen3.6-35B-A3B" }]);
    expect(gateVisionModel("Qwen/Qwen3.6-35B-A3B", registry).allowed).toBe(true);
    recordLearnedVisionServingUnavailable("Qwen/Qwen3.6-35B-A3B");
    const result = gateVisionModel("Qwen/Qwen3.6-35B-A3B", registry);
    expect(result.allowed).toBe(false);
    expect(result.reason).toMatch(/mmproj|image input/i);
  });
});
