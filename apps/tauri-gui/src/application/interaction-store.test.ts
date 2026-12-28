import { describe, expect, it } from "vitest";
import { readPendingPermission, readPendingUserInput } from "./interaction-store.js";

describe("readPendingPermission", () => {
  it("keeps the agent's stated purpose apart from the runtime's reason", () => {
    const view = readPendingPermission({
      toolCallId: "c1",
      toolName: "browser",
      reason: "Open https://example.com",
      purpose: "  check the landing page  "
    });
    expect(view?.reason).toBe("Open https://example.com");
    expect(view?.purpose).toBe("check the landing page");
    expect(
      readPendingPermission({ toolCallId: "c1", toolName: "browser", reason: "x", purpose: " " })
        ?.purpose
    ).toBeUndefined();
  });

  it("reads shell prompts with the runtime's dialog text and safety detail", () => {
    expect(
      readPendingPermission({
        toolCallId: "c1",
        toolName: "shell_start",
        reason: "Needs approval",
        command: "rm -rf /tmp/x",
        safetyWarning: "Destructive",
        presentation: {
          title: "Run this command?",
          subtitle: "shell start",
          preview: "rm -rf /tmp/x",
          alwaysLabel: "Always",
          alwaysOptions: []
        }
      })
    ).toEqual({
      toolCallId: "c1",
      toolName: "shell_start",
      reason: "Needs approval",
      safetyWarning: "Destructive",
      isPathPrompt: false,
      presentation: {
        title: "Run this command?",
        subtitle: "shell start",
        preview: "rm -rf /tmp/x",
        alwaysLabel: "Always",
        alwaysOptions: []
      }
    });
  });

  it("reads every scope of a prompt in the runtime's order and drops malformed ones", () => {
    const view = readPendingPermission({
      toolCallId: "c1",
      toolName: "shell_exec",
      reason: "",
      presentation: {
        title: "Run this command?",
        subtitle: "shell exec",
        alwaysLabel: "Always",
        alwaysOptions: [
          { id: "rule", kind: "rule", label: "Always on a.example", help: "h", value: "r" },
          {
            id: "prefix",
            kind: "prefix",
            label: "Commands starting with npm",
            help: "h",
            value: "npm",
            values: ["npm", "npx"]
          },
          { id: "mode", kind: "mode", label: "Allow edits", help: "h", value: "accept-edits" },
          { id: "x", kind: "unknown", label: "?", value: "?" },
          { kind: "path", label: "no id", value: "/p" }
        ]
      }
    });
    expect(view?.presentation.alwaysOptions.map((option) => [option.id, option.values])).toEqual([
      ["rule", ["r"]],
      ["prefix", ["npm", "npx"]],
      ["mode", ["accept-edits"]]
    ]);
  });

  it("reads an MCP call's argument fields and drops malformed ones", () => {
    const view = readPendingPermission({
      toolCallId: "c1",
      toolName: "mcp_garden_run_script",
      reason: "",
      presentation: {
        title: "Approval needed",
        subtitle: "Garden · Run Script",
        alwaysLabel: "Always",
        alwaysOptions: [],
        fields: [
          { label: "Script", value: "print(4)", block: true, depth: 0 },
          { label: "Dry run", value: "No", hint: "Only check it", depth: 1 },
          { label: 3, value: "broken" }
        ]
      }
    });
    expect(view?.presentation.fields).toEqual([
      { label: "Script", value: "print(4)", block: true, depth: 0 },
      { label: "Dry run", value: "No", hint: "Only check it", block: false, depth: 1 }
    ]);
  });

  it("shows only the tool name when a runtime sent no dialog text", () => {
    expect(
      readPendingPermission({ toolCallId: "c1", toolName: "shell_exec" })?.presentation
    ).toEqual({ title: "shell_exec", subtitle: "", alwaysLabel: "", alwaysOptions: [] });
  });

  it("reads the diff of a file change", () => {
    const diff = "--- a.txt\n+++ a.txt\n@@ -1,1 +1,1 @@\n-one\n+uno";
    const view = readPendingPermission({
      toolCallId: "c1",
      toolName: "workspace_replace",
      reason: "edit",
      presentation: { title: "Allow?", diff }
    });
    expect(view?.presentation.diff).toBe(diff);
  });

  it("detects path prompts", () => {
    const view = readPendingPermission({
      toolCallId: "c1",
      toolName: "write",
      reason: "",
      commandSegments: ["write", "a.ts"],
      rememberPathPrefix: "/ws"
    });
    expect(view?.isPathPrompt).toBe(true);
  });

  it("rejects identity-less payloads and passes nulls through", () => {
    expect(readPendingPermission(null)).toBeNull();
    expect(readPendingPermission({ toolName: "x" })).toBeNull();
    expect(readPendingPermission("nope")).toBeNull();
  });
});

describe("readPendingUserInput", () => {
  it("reads choice prompts with options and steps", () => {
    expect(
      readPendingUserInput({
        id: "q1",
        kind: "choice",
        question: "Pick one",
        options: [{ id: "o1", label: "One", description: "First" }],
        allowFreeform: true,
        stepIndex: 0,
        stepCount: 2
      })
    ).toEqual({
      id: "q1",
      kind: "choice",
      question: "Pick one",
      options: [{ id: "o1", label: "One", description: "First" }],
      allowFreeform: true,
      stepLabel: "1/2",
      walk: { isFirst: true, isLast: false }
    });
  });

  it("hands a revisited step its earlier answer", () => {
    const view = readPendingUserInput({
      id: "q1",
      question: "Pick one",
      options: [{ id: "o1", label: "One" }],
      stepIndex: 1,
      stepCount: 2,
      answered: { answer: "One", optionId: "o1" }
    });
    expect(view?.walk).toEqual({ isFirst: false, isLast: true });
    expect(view?.answered).toEqual({ answer: "One", optionId: "o1" });
  });

  it("reads multiSelect only on a choice with several options", () => {
    const options = [
      { id: "a", label: "A" },
      { id: "b", label: "B" }
    ];
    expect(
      readPendingUserInput({ id: "q", question: "Q?", kind: "choice", options, multiSelect: true })
        ?.multiSelect
    ).toBe(true);
    expect(readPendingUserInput({ id: "q", question: "Q?", options })?.multiSelect).toBeUndefined();
    expect(
      readPendingUserInput({ id: "q", question: "Q?", options: [options[0]], multiSelect: true })
        ?.multiSelect
    ).toBeUndefined();
  });

  it("falls back missing kinds by option presence and exotic kinds to freeform", () => {
    expect(
      readPendingUserInput({ id: "q", question: "Q?", options: [], allowFreeform: false })?.kind
    ).toBe("text");
    expect(
      readPendingUserInput({ id: "q", question: "Q?", options: [{ id: "o", label: "O" }] })?.kind
    ).toBe("choice");
    const tree = readPendingUserInput({ id: "q", question: "Q?", kind: "treeSelect", options: [] });
    expect(tree?.kind).toBe("other");
    expect(tree?.fallbackHint).toContain("type the selected value");
    // Swift `progressLabel`: single-step asks carry no counter.
    expect(
      readPendingUserInput({ id: "q", question: "Q?", stepIndex: 0, stepCount: 1 })?.stepLabel
    ).toBeUndefined();
  });

  it("rejects malformed prompts", () => {
    expect(readPendingUserInput(null)).toBeNull();
    expect(readPendingUserInput({ id: "q" })).toBeNull();
    expect(readPendingUserInput({ id: "", question: "Q" })).toBeNull();
  });
});
