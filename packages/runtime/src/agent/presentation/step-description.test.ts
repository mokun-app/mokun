import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { STEP_DESCRIPTION_KEY } from "../../tools/definitions/step-description-param.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { resolveStepDescription, stepDescriptionTools } from "./step-description.js";

describe("resolveStepDescription", () => {
  it("reads the description of a tool that declares it, as one line", () => {
    expect(
      resolveStepDescription("shell_exec", {
        command: "npm test -- --run",
        description: "  Run the unit\n tests  "
      })
    ).toBe("Run the unit tests");
  });

  it("ignores a description key on a tool that does not declare it", () => {
    expect(
      resolveStepDescription("synthesize_skill", { description: "A skill for invoices" })
    ).toBeUndefined();
    expect(resolveStepDescription("mcp_tracker_create_issue", { description: "Bug" })).toBe(
      undefined
    );
  });

  it("reads a closed value from streaming arguments", () => {
    expect(
      resolveStepDescription(
        "shell_exec",
        {},
        '{"command": "git log --oneline -5", "description": "Zeige die letzten Commits"'
      )
    ).toBe("Zeige die letzten Commits");
    expect(
      resolveStepDescription("shell_exec", {}, '{"command": "ls", "description": "Lis')
    ).toBeUndefined();
  });

  it("cuts a long description at a grapheme boundary", () => {
    const long = "Prüfe ".repeat(30);
    const line = resolveStepDescription("run_analysis", { description: long })!;
    expect(line.endsWith("…")).toBe(true);
    expect(line.length).toBeLessThan(long.length);
  });
});

describe("step description on the rail", () => {
  const args = {
    command: "grep -rn 'accent' src/theme.swift",
    description: "Find the accent color"
  };

  it("titles a running and a finished shell step with the description", () => {
    for (const phase of ["running", "completed"] as const) {
      const presentation = buildToolPresentation({ toolName: "shell_exec", args, phase });
      expect(presentation.title).toBe("Find the accent color");
      expect(presentation.command).toBe(args.command);
      expect(presentation.subtitle).toBeUndefined();
    }
  });

  it("shows no word of the command beside a described title, also for a loop or inline code", () => {
    for (const command of [
      'for f in src/*.js; do wc -l "$f"; done',
      "node -e \"const s=require('http').createServer();s.listen(8123)\" & echo started"
    ]) {
      const presentation = buildToolPresentation({
        toolName: "shell_exec",
        args: { command, description: "Count lines per file" },
        phase: "completed"
      });
      expect(presentation.subtitle).toBeUndefined();
      expect(presentation.summary).toBe("");
    }
  });

  it("keeps the failure title and shows the description beneath it", () => {
    const presentation = buildToolPresentation({
      toolName: "shell_exec",
      args,
      phase: "failed",
      isError: true
    });
    expect(presentation.title).not.toBe("Find the accent color");
    expect(presentation.subtitle).toBe("Find the accent color");
  });

  it("keeps the catalog title when the call carries no description", () => {
    const presentation = buildToolPresentation({
      toolName: "shell_exec",
      args: { command: args.command },
      phase: "completed"
    });
    expect(presentation.title).not.toBe("Find the accent color");
  });
});

describe("step description schema", () => {
  it("sits after the keys a model names first and before the optional working keys", () => {
    const keyBefore: Record<string, string> = {
      shell_exec: "command",
      shell_start: "command",
      run_analysis: "header_row"
    };
    expect([...stepDescriptionTools()].sort()).toEqual(Object.keys(keyBefore).sort());
    for (const tool of BUILTIN_TOOLS.filter((t) => stepDescriptionTools().has(t.function.name))) {
      const keys = Object.keys(
        (tool.function.parameters as { properties: Record<string, unknown> }).properties
      );
      const at = keys.indexOf(STEP_DESCRIPTION_KEY);
      expect(keys[at - 1], tool.function.name).toBe(keyBefore[tool.function.name]);
    }
  });
});
