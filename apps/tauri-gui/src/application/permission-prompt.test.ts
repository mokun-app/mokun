import { describe, expect, it } from "vitest";
import { readPendingPermission, samePendingPermission } from "./interaction-store.js";
import { isRefusedPermission, safetyFootnote } from "./permission-prompt.js";

function prompt(overrides: Record<string, unknown>) {
  const view = readPendingPermission({
    toolCallId: "c1",
    toolName: "shell_exec",
    reason: "",
    ...overrides
  });
  if (!view) throw new Error("fixture must decode");
  return view;
}

describe("a dry run's question", () => {
  it("decodes the dryRun and tells apart a changed title", () => {
    const view = prompt({
      toolName: "mcp_mail_send",
      reason: "Send mail",
      dryRun: { hint: "destructive" },
      presentation: {
        title: "Simulation: run Send mail for real?",
        subtitle: "",
        alwaysOptions: []
      }
    });
    expect(view.dryRun).toEqual({ hint: "destructive" });
    expect(view.presentation.title).toBe("Simulation: run Send mail for real?");
    expect(prompt({ toolName: "mcp_mail_send" }).dryRun).toBeUndefined();
    expect(
      samePendingPermission(view, prompt({ toolName: "mcp_mail_send", reason: "Send mail" }))
    ).toBe(false);
  });
});

describe("samePendingPermission", () => {
  const option = (value: string) => ({ id: "prefix", kind: "prefix", label: value, value });

  it("treats a changed scope list as a different prompt", () => {
    const withScope = (value: string) =>
      prompt({ presentation: { title: "t", alwaysOptions: [option(value)] } });
    expect(samePendingPermission(withScope("npm test"), withScope("npm test"))).toBe(true);
    expect(samePendingPermission(withScope("npm test"), withScope("npm"))).toBe(false);
  });
});

describe("refusals", () => {
  it("explains refusals and flagged commands", () => {
    const refused = prompt({ safetyLevel: "secret_write" });
    expect(isRefusedPermission(refused)).toBe(true);
    expect(safetyFootnote(refused)).toBe("Mokun will not run this.");
    expect(safetyFootnote(prompt({ safetyLevel: "destructive" }))).toContain(
      "cannot be remembered"
    );
  });
});
