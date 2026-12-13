import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const workspaceRoot = path.resolve(import.meta.dirname, "../../../..");

function readJson(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

describe("config schema compatibility", () => {
  it("accepts baseline config sample", () => {
    const schema = readJson(path.join(workspaceRoot, "contracts/config.schema.json")) as {
      required?: string[];
    };

    const baselineConfig = {
      schemaVersion: "1.0.0",
      provider: {
        baseUrl: "http://localhost:1234/v1",
        apiKey: "lm-studio",
        /** 20 minutes — local models and sub-agent routing need longer timeouts. */
        requestTimeoutMs: 1_200_000
      },
      model: {
        default: "qwen3.5-35b-a3b",
        planner: null,
        coder: null,
        vision: null
      },
      context: {
        maxPromptTokens: 32768,
        safetyBufferPercent: 12,
        maxTurns: 14
      },
      features: {
        internetEnabled: true,
        mcpEnabled: true,
        docsyncEnabled: true,
        imageInputEnabled: true
      }
    };

    const requiredTopLevel = new Set(schema.required ?? []);

    for (const key of requiredTopLevel) {
      expect(key in baselineConfig).toBe(true);
    }

    expect(baselineConfig.schemaVersion).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/);
    expect(baselineConfig.provider.requestTimeoutMs).toBeGreaterThanOrEqual(1000);
    expect(baselineConfig.context.safetyBufferPercent).toBeGreaterThanOrEqual(0);
    expect(baselineConfig.context.safetyBufferPercent).toBeLessThanOrEqual(50);
  });
});
