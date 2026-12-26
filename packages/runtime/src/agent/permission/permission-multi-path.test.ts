import { describe, expect, it, vi } from "vitest";

import { PermissionPolicyEngine, type PolicyRule } from "../../permissions/policy-engine.js";
import { EXTERNAL_READ_ARGUMENTS } from "../../tools/tool-effects-path-arguments.js";
import { TOOL_EFFECTS } from "../../tools/tool-effects.js";
import { DEFAULT_TOOL_RISK_MAP } from "../turn/tool-call/tool-risk-map.js";
import { createPermissionMiddleware } from "./permission-middleware.js";

const COVERED = "/granted-folder/a.txt";
const UNCOVERED = "/elsewhere-folder/private/b.txt";

function call(name: string, args: Record<string, unknown>) {
  return {
    id: "c1",
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) }
  };
}

async function asksFor(
  toolName: string,
  args: Record<string, unknown>,
  rule: PolicyRule
): Promise<boolean> {
  const ask = vi.fn(async () => false);
  const middleware = createPermissionMiddleware(
    new PermissionPolicyEngine([rule]),
    { ask },
    DEFAULT_TOOL_RISK_MAP,
    undefined,
    undefined,
    undefined,
    "/ws"
  )(async () => "ran")!;
  const outcome = await middleware(call(toolName, args));
  expect(outcome === "ran").toBe(ask.mock.calls.length === 0);
  return ask.mock.calls.length > 0;
}

const readTools = Object.entries(EXTERNAL_READ_ARGUMENTS).filter(([, keys]) =>
  keys.includes("paths")
);

const writeShapes: [string, Record<string, unknown>][] = Object.entries(TOOL_EFFECTS).flatMap(
  ([tool, spec]) => {
    if (!spec.writesFiles) return [];
    return spec.pathArguments.flatMap((arg): [string, Record<string, unknown>][] => {
      if (arg.kind === "paths") return [[tool, { [arg.key]: [COVERED, UNCOVERED] }]];
      if (arg.kind !== "nested") return [];
      const entries = [COVERED, UNCOVERED].map((file) => ({ [arg.pathKey]: file }));
      return [[tool, { [arg.key]: entries }]];
    });
  }
);

describe("a remembered folder covers a call only when it covers every path", () => {
  it("derives its tool lists from the registry", () => {
    expect(readTools.length).toBeGreaterThan(0);
    expect(writeShapes.length).toBeGreaterThan(0);
  });

  it.each(readTools)("%s: covered first, uncovered second still asks", async (tool) => {
    const rule: PolicyRule = {
      id: "remembered-read",
      decision: "allow",
      pathPrefix: "/granted-folder",
      access: "read"
    };
    expect(await asksFor(tool, { paths: [COVERED, UNCOVERED] }, rule)).toBe(true);
    expect(await asksFor(tool, { paths: [UNCOVERED, COVERED] }, rule)).toBe(true);
    expect(await asksFor(tool, { paths: [COVERED] }, rule)).toBe(false);
  });

  it.each(writeShapes)("%s: covered first, uncovered second still asks", async (tool, args) => {
    const rule: PolicyRule = {
      id: "remembered-write",
      decision: "allow",
      pathPrefix: "/granted-folder",
      access: "write"
    };
    expect(await asksFor(tool, args, rule)).toBe(true);
  });
});
