import { describe, expect, it } from "vitest";

import {
  approvalModeAutoAllows,
  approvalModeRequiresAsk,
  parseApprovalMode,
  planModeRefusal
} from "./approval-mode.js";

const call = (overrides: Partial<Parameters<typeof approvalModeAutoAllows>[1]> = {}) => ({
  executesShellCommand: false,
  isStdinDelivery: false,
  flagged: false,
  escalate: false,
  osSandboxActive: false,
  ...overrides
});

describe("approval modes", () => {
  it("plan mode names what a verifier or process killer does instead of a workspace change", () => {
    expect(planModeRefusal("plan", "workspace_verify_project", "{}")).toMatch(
      /runs project code or writes state and is not run/
    );
    expect(planModeRefusal("plan", "workspace_replace", "{}")).toMatch(
      /changes the workspace and is not run/
    );
  });

  it("plan mode refuses mutating calls and lets reads run", () => {
    expect(planModeRefusal("plan", "workspace_replace", '{"path":"a.ts"}')).toMatch(/plan mode/);
    expect(planModeRefusal("plan", "shell_exec", '{"command":"npm install"}')).toMatch(/plan mode/);
    expect(planModeRefusal("plan", "shell_exec", '{"command":"ls"}')).toBeUndefined();
    expect(planModeRefusal("plan", "workspace_read", '{"path":"a.ts"}')).toBeUndefined();
    expect(planModeRefusal("plan", "git", '{"action":"status"}')).toBeUndefined();
    expect(planModeRefusal("accept-edits", "workspace_replace", "{}")).toBeUndefined();
  });

  it("plan mode is fail-closed: tools without a read-only declaration are refused", () => {
    for (const [tool, args] of [
      ["mcp_github_create_issue", "{}"],
      ["shell_task", '{"action":"stdin","task_id":"t1","input":"rm -rf src"}'],
      ["shell_stdin", '{"task_id":"t1","input":"x"}'],
      ["update_project_instructions", "{}"],
      ["enable_mcp_server", '{"server":"x"}'],
      ["some_future_tool", "{}"]
    ] as const) {
      expect(planModeRefusal("plan", tool, args), tool).toMatch(/plan mode/);
    }
    expect(
      planModeRefusal("plan", "shell_task", '{"action":"read","task_id":"t1"}')
    ).toBeUndefined();
    expect(
      planModeRefusal("plan", "mcp_docs_search", "{}", {
        isMcpToolReadOnly: (name) => name === "mcp_docs_search"
      })
    ).toBeUndefined();
  });

  it("ask mode asks before file edits only", () => {
    expect(approvalModeRequiresAsk("ask", "workspace_create", '{"path":"a.ts"}')).toBe(true);
    expect(approvalModeRequiresAsk("ask", "workspace_read", '{"path":"a.ts"}')).toBe(false);
    expect(approvalModeRequiresAsk("accept-edits", "workspace_create", "{}")).toBe(false);
  });

  it("ask mode asks for a shell command that changes files, not for one that only reads", () => {
    const shell = (command: string) => JSON.stringify({ command });
    expect(
      approvalModeRequiresAsk("ask", "shell_exec", shell("mkdir -p Fotos && mv a.jpg Fotos/"))
    ).toBe(true);
    expect(approvalModeRequiresAsk("ask", "shell_exec", shell("npm test"))).toBe(true);
    expect(approvalModeRequiresAsk("ask", "shell_start", shell("npm run dev"))).toBe(true);
    expect(approvalModeRequiresAsk("ask", "shell_exec", shell("ls -la && cat notes.txt"))).toBe(
      false
    );
    expect(approvalModeRequiresAsk("ask", "shell_exec", shell("git status"))).toBe(false);
    expect(approvalModeRequiresAsk("accept-edits", "shell_exec", shell("mv a b"))).toBe(false);
  });

  it("full-auto never auto-allows flagged, escalating or unsandboxed shell", () => {
    expect(approvalModeAutoAllows("full-auto", call())).toBe(true);
    expect(approvalModeAutoAllows("full-auto", call({ executesShellCommand: true }))).toBe(false);
    expect(
      approvalModeAutoAllows(
        "full-auto",
        call({ executesShellCommand: true, osSandboxActive: true })
      )
    ).toBe(true);
    expect(
      approvalModeAutoAllows(
        "full-auto",
        call({ executesShellCommand: true, osSandboxActive: true, flagged: true })
      )
    ).toBe(false);
    expect(approvalModeAutoAllows("full-auto", call({ escalate: true }))).toBe(false);
    expect(approvalModeAutoAllows("accept-edits", call())).toBe(false);
  });

  it("parses only known modes", () => {
    expect(parseApprovalMode("plan")).toBe("plan");
    expect(parseApprovalMode("bypass")).toBeUndefined();
  });
});
