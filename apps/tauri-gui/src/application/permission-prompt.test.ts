import { describe, expect, it } from "vitest";
import { readPendingPermission, samePendingPermission } from "./interaction-store.js";
import { askFlags, safetyFootnote } from "./permission-prompt.js";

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

describe("ask flags", () => {
  it("takes the runtime's flags over the raw level", () => {
    const sent = prompt({
      safetyLevel: "destructive",
      presentation: { title: "t", canAllow: false, refused: true, flagged: false }
    });
    expect(askFlags(sent)).toEqual({ canAllow: false, refused: true, flagged: false });
    expect(safetyFootnote(sent)).toBe("Mokun will not run this.");
  });

  it("reads the level only when the runtime sends no flags", () => {
    const refused = prompt({ safetyLevel: "secret_write" });
    expect(askFlags(refused)).toEqual({ canAllow: false, refused: true, flagged: false });
    const flagged = prompt({ safetyLevel: "destructive", safetyWarning: "Deletes files" });
    expect(askFlags(flagged)).toEqual({ canAllow: true, refused: false, flagged: true });
    expect(safetyFootnote(flagged)).toContain("cannot be remembered");
  });
});
