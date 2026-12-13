import { describe, expect, it } from "vitest";
import { WORKSPACE_QA_TOOL_SCHEMAS } from "./workspace-qa-tool-schemas.js";

describe("workspace_verify_project frontdoor schema", () => {
  it("exposes one compact verify frontdoor for its two profiles", () => {
    const verify = WORKSPACE_QA_TOOL_SCHEMAS.find(
      (tool) => tool.function.name === "workspace_verify_project"
    )!.function;
    const properties = verify.parameters?.properties as Record<string, { enum?: string[] }>;
    expect(properties.profile?.enum).toEqual(["default", "full"]);
    expect(properties.checks?.enum).toBeUndefined();
    expect(
      (verify.parameters?.properties as Record<string, { items?: { enum?: string[] } }>).checks
        ?.items?.enum
    ).toEqual([
      "consistency",
      "contract",
      "quality",
      "perf",
      "integration",
      "asset_integration",
      "web_smoke",
      "package_security",
      "environment"
    ]);
  });
});
