import { describe, expect, it } from "vitest";

import { compactToolDefinitions } from "../../agent/compact-tool-schemas.js";
import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { BOOTSTRAP_STACK_TOOLS } from "./bootstrap-stack-tools.js";
import { PROJECT_MAP_TOOLS } from "./project-map-tools.js";
import { WORKSPACE_QA_TOOL_SCHEMAS } from "./workspace-qa-tool-schemas.js";
import { WORKPLAN_TOOLS } from "./workplan-tools.js";

/** The text a model reads for a card: the full definition and its compact wire form. */
function modelFacingText(specs: ProviderToolDefinition[]): string {
  return JSON.stringify([...specs, ...compactToolDefinitions(specs)]);
}

function toolNamed(name: string): ProviderToolDefinition[] {
  const spec = WORKSPACE_QA_TOOL_SCHEMAS.find((tool) => tool.function.name === name);
  if (!spec) throw new Error(`no ${name} definition`);
  return [spec];
}

describe("workplan and project_map cards stay stack-free", () => {
  const stackTokens = ["index.html", "js/*.js", "css/**", "modular-core", "prisma", "auth.login"];

  it.each([
    ["workplan", WORKPLAN_TOOLS],
    ["project_map", PROJECT_MAP_TOOLS]
  ])("%s names no stack, layout or path convention", (_name, specs) => {
    const text = modelFacingText(specs);
    expect(text.length).toBeGreaterThan(100);
    for (const token of stackTokens) expect(text, token).not.toContain(token);
  });

  it("workplan does not announce a write fence the harness never enforces", () => {
    expect(modelFacingText(WORKPLAN_TOOLS)).not.toContain(
      "writes outside these patterns are blocked"
    );
  });

  // The plan is per conversation under `.mokun/sessions/<sid>/`; a path (or a
  // session id) in the card would be wrong and would break schema byte
  // stability across chats.
  it("workplan names no storage path in its long or compact description", () => {
    for (const spec of [...WORKPLAN_TOOLS, ...compactToolDefinitions(WORKPLAN_TOOLS)]) {
      expect(spec.function.description ?? "").not.toMatch(/\.mokun\/|workplan\.json/);
    }
  });
});

describe("workspace_bootstrap_stack stays an opt-in catalog", () => {
  const description = BOOTSTRAP_STACK_TOOLS[0]!.function.description ?? "";

  it("describes bootstrap as opt-in and does not mandate it over hand-written manifests", () => {
    expect(description).toMatch(/opt-in/i);
    expect(modelFacingText(BOOTSTRAP_STACK_TOOLS)).not.toMatch(/instead of hand-writing/i);
  });
});

describe("workspace_perf_scan stays job-neutral", () => {
  it("does not describe the job as interactive web apps or particles", () => {
    const text = modelFacingText(toolNamed("workspace_perf_scan"));
    expect(text).not.toMatch(/interactive web apps/i);
    expect(text).not.toContain("particle");
  });
});
