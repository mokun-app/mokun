import { describe, expect, it } from "vitest";
import { shortenParameterDescription } from "../agent/parameter-description-shortener.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import {
  PURPOSE_DECLARING_TOOLS,
  readToolCallPurpose,
  TOOL_CALL_PURPOSE_ARGUMENT,
  TOOL_CALL_PURPOSE_PARAMETER
} from "./tool-call-purpose.js";

describe("tool call purpose", () => {
  it("is read exactly for the builtins that declare the shared parameter", () => {
    const declaring = BUILTIN_TOOLS.filter((tool) => {
      const props = (
        tool.function.parameters as { properties?: Record<string, unknown> } | undefined
      )?.properties;
      return props?.[TOOL_CALL_PURPOSE_ARGUMENT] === TOOL_CALL_PURPOSE_PARAMETER;
    }).map((tool) => tool.function.name);
    expect([...PURPOSE_DECLARING_TOOLS].sort()).toEqual(declaring.sort());
  });

  it("survives the code-mode description cut with its meaning", () => {
    const short = shortenParameterDescription(TOOL_CALL_PURPOSE_PARAMETER.description);
    expect(short).toMatch(/^Why you take this step/);
    expect(short).toMatch(/approves/);
  });

  it("reads one clean, bounded line and ignores tools that did not opt in", () => {
    expect(readToolCallPurpose("browser", { purpose: "  submit the\nsignup form  " })).toBe(
      "submit the signup form"
    );
    expect(readToolCallPurpose("browser", { purpose: "pay‮evil" })).toBe("payevil");
    expect(readToolCallPurpose("browser", { purpose: "x".repeat(400) })?.length).toBe(160);
    expect(readToolCallPurpose("browser", { purpose: "   " })).toBeUndefined();
    expect(readToolCallPurpose("browser", { purpose: 3 })).toBeUndefined();
    expect(readToolCallPurpose("mcp_github_create_issue", { purpose: "spoofed" })).toBeUndefined();
  });
});
