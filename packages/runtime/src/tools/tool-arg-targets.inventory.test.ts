import { describe, expect, it } from "vitest";
import { compactToolDefinitions } from "../agent/compact-tool-schemas.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import {
  formatTargetKeys,
  missingTargetError,
  TOOL_COMPANION_KEYS,
  TOOL_OPEN_FILTER_KEYS,
  TOOL_RETIRED_VALUES,
  TOOL_PLURAL_TWINS,
  TOOL_TARGET_KEYS
} from "./tool-arg-targets.js";

describe("tool target keys", () => {
  it("names only declared, optional root keys of the schema the model is shown", () => {
    const wire = new Map(
      [...BUILTIN_TOOLS, ...compactToolDefinitions(BUILTIN_TOOLS)].map((tool) => [
        tool.function.name,
        tool.function.parameters as { properties?: Record<string, unknown>; required?: unknown }
      ])
    );
    const problems: string[] = [];
    for (const [tool, keys] of Object.entries(TOOL_TARGET_KEYS)) {
      const parameters = wire.get(tool);
      if (!parameters) {
        problems.push(`${tool}: not a builtin`);
        continue;
      }
      if (keys.length === 0) problems.push(`${tool}: empty group`);
      const declared = Object.keys(parameters.properties ?? {});
      const required = Array.isArray(parameters.required) ? (parameters.required as string[]) : [];
      for (const key of keys) {
        if (!declared.includes(key)) problems.push(`${tool}.${key}: not declared`);
        // A required key is forced by the grammar — it can never be foreclosed.
        if (required.includes(key)) problems.push(`${tool}.${key}: required`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("declares companion keys as optional root keys of the wire schema", () => {
    const wire = new Map(
      BUILTIN_TOOLS.map((tool) => [
        tool.function.name,
        tool.function.parameters as { properties?: Record<string, unknown>; required?: unknown }
      ])
    );
    const problems: string[] = [];
    for (const [tool, byKey] of Object.entries(TOOL_COMPANION_KEYS)) {
      const parameters = wire.get(tool);
      if (!parameters) {
        problems.push(`${tool}: not a builtin`);
        continue;
      }
      const declared = Object.keys(parameters.properties ?? {});
      const required = Array.isArray(parameters.required) ? (parameters.required as string[]) : [];
      for (const [key, partners] of Object.entries(byKey)) {
        for (const name of [key, ...partners]) {
          if (!declared.includes(name)) problems.push(`${tool}.${name}: not declared`);
          if (required.includes(name)) problems.push(`${tool}.${name}: required`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("declares twins inside the tool's target group and open filters as optional enums", () => {
    const wire = new Map(
      BUILTIN_TOOLS.map((tool) => [
        tool.function.name,
        tool.function.parameters as {
          properties?: Record<string, { enum?: unknown }>;
          required?: unknown;
        }
      ])
    );
    const problems: string[] = [];
    for (const [tool, twins] of Object.entries(TOOL_PLURAL_TWINS)) {
      for (const [scalar, plural] of Object.entries(twins)) {
        const group = TOOL_TARGET_KEYS[tool] ?? [];
        if (!group.includes(scalar) || !group.includes(plural)) {
          problems.push(`${tool}: ${scalar}/${plural} not a target group`);
        }
      }
    }
    for (const [tool, keys] of Object.entries(TOOL_OPEN_FILTER_KEYS)) {
      const parameters = wire.get(tool);
      const required = Array.isArray(parameters?.required) ? (parameters.required as string[]) : [];
      for (const key of keys) {
        if (!Array.isArray(parameters?.properties?.[key]?.enum))
          problems.push(`${tool}.${key}: no enum`);
        if (required.includes(key)) problems.push(`${tool}.${key}: required`);
      }
    }
    for (const [tool, keys] of Object.entries(TOOL_RETIRED_VALUES)) {
      for (const [key, map] of Object.entries(keys)) {
        const allowed = wire.get(tool)?.properties?.[key]?.enum;
        if (!Array.isArray(allowed)) {
          problems.push(`${tool}.${key}: no enum`);
          continue;
        }
        for (const [retired, target] of Object.entries(map)) {
          if (allowed.includes(retired)) problems.push(`${tool}.${key}: ${retired} still offered`);
          if (!allowed.includes(target)) problems.push(`${tool}.${key}: ${target} not offered`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("names the group in the handler error", () => {
    expect(formatTargetKeys(["url"])).toBe("`url`");
    expect(formatTargetKeys(["url", "urls"])).toBe("`url` or `urls`");
    expect(missingTargetError("workspace_read")).toBe(
      "workspace_read requires `path`, `paths` or `ref`"
    );
    expect(() => missingTargetError("workspace_ls")).toThrow();
  });
});
