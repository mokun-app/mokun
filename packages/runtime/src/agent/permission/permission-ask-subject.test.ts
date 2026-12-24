import { describe, expect, it } from "vitest";
import { renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import { resolvePermissionAskPreflight } from "./permission-ask-policy.js";
import { buildNonCommandPermissionReason } from "./permission-ask-subject.js";
import { toolCallSubjectPhrase, writeSubjectPhrase } from "./permission-ask-subject.js";

function askReason(toolName: string, args: Record<string, unknown>): string {
  const verdict = resolvePermissionAskPreflight({
    toolName,
    toolArgumentsJson: JSON.stringify(args),
    askReason: "approval mode: ask before edits",
    workspaceRoot: "/tmp/ws",
    osSandboxActive: false,
    shellAutoApprove: false,
    allowedCommands: [],
    approvalMode: "ask"
  });
  if (verdict.kind !== "ask") throw new Error(`expected an ask, got ${verdict.kind}`);
  expect(verdict.prompt.displayReason).toBe(renderBasePhrase(verdict.prompt.displayReasonPhrase));
  return verdict.prompt.displayReason;
}

describe("the permission dialog names what a write tool changes", () => {
  it("names the single path of a delete as the model passed it", () => {
    expect(askReason("workspace_delete", { path: "notes/old-draft.md" })).toBe(
      "workspace delete: notes/old-draft.md"
    );
  });

  it("lists every path of a multi-path delete", () => {
    expect(askReason("workspace_delete", { paths: ["src/a.ts", "src/b.ts"] })).toBe(
      "workspace delete (2):\nsrc/a.ts\nsrc/b.ts"
    );
  });

  it("reads a JSON-stringified paths array like the handler does", () => {
    expect(
      buildNonCommandPermissionReason("workspace_delete", { paths: '["src/a.ts","src/b.ts"]' })
    ).toBe("workspace delete (2):\nsrc/a.ts\nsrc/b.ts");
  });

  it("flags a recursive delete", () => {
    expect(askReason("workspace_delete", { path: "build", recursive: true })).toBe(
      "workspace delete: build\nDirectories are deleted together with everything inside them."
    );
    expect(askReason("workspace_delete", { path: "build", recursive: false })).toBe(
      "workspace delete: build"
    );
  });

  it("bounds a long list and says how many paths it left out", () => {
    const paths = Array.from({ length: 15 }, (_, index) => `tmp/file-${index}.txt`);
    const reason = askReason("workspace_delete", { paths });
    expect(reason.startsWith("workspace delete (15):\ntmp/file-0.txt\n")).toBe(true);
    expect(reason).toContain("tmp/file-11.txt");
    expect(reason).not.toContain("tmp/file-12.txt");
    expect(reason.endsWith("\nand 3 more")).toBe(true);
  });

  it("shows both ends of a move", () => {
    expect(askReason("workspace_move", { from: "docs/draft.md", to: "docs/final.md" })).toBe(
      "move docs/draft.md to docs/final.md"
    );
  });

  it("names the files of any write tool that declares them in its effects", () => {
    expect(askReason("workspace_create", { path: "src/new.ts", content: "export {};" })).toBe(
      "workspace create: src/new.ts"
    );
  });

  it("names nothing for a call without path arguments", () => {
    expect(writeSubjectPhrase("workspace_revert", { scope: "last_transaction" })).toBeUndefined();
    expect(writeSubjectPhrase("workspace_read", { path: "src/a.ts" })).toBeUndefined();
    expect(buildNonCommandPermissionReason("workspace_revert", { scope: "last_transaction" })).toBe(
      "undoing earlier changes"
    );
  });
});

describe("the permission dialog for a pull request", () => {
  const create = { action: "pr_review", operation: "create", title: "Tidy the orchard planner" };

  it("shows the title and a bounded preview of the body it publishes", () => {
    const body = `Moves the harvest scheduler.\n${"detail ".repeat(200)}`;
    const text = renderBasePhrase(toolCallSubjectPhrase("git", { ...create, body }));
    expect(text).toContain("Tidy the orchard planner");
    expect(text).toContain("Moves the harvest scheduler.");
    expect(text.length).toBeLessThan(900);
  });

  it("names only the title when there is no body", () => {
    expect(renderBasePhrase(toolCallSubjectPhrase("git", create))).not.toContain("\n");
  });
});
