// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { PermissionRulesSettings } from "./PermissionRulesSettings.js";
import { EMPTY_PERMISSION_RULES, type PermissionRulesView } from "../../domain/permission-rules.js";

const VIEW: PermissionRulesView = {
  editableLayers: [],
  files: [
    {
      path: "/Library/Application Support/Mokun/managed-permissions.json",
      source: "managed",
      exists: false
    },
    { path: "/cfg/permissions.json", source: "user", exists: true },
    { path: "/ws/.claude/settings.json", source: "claude-import", exists: true }
  ],
  rules: [
    { raw: "Bash(npm test:*)", decision: "allow", source: "user" },
    { raw: "Read(./secrets/**)", decision: "deny", source: "project" },
    { raw: "Bash(git push:*)", decision: "ask", source: "local" }
  ],
  ignoredAllowRules: ["Bash(rm:*)"],
  defaultMode: "accept-edits",
  errors: ["/ws/.mokun/permissions.local.json: Unexpected token"]
};

describe("PermissionRulesSettings", () => {
  it("lists files, rules by decision, ignored allow rules, default mode and errors", async () => {
    const actions = { load: vi.fn().mockResolvedValue(VIEW) };
    render(<PermissionRulesSettings mode="light" actions={actions} />);

    const files = await screen.findByRole("list", { name: "Permission files" });
    const fileRows = within(files).getAllByRole("listitem");
    expect(fileRows).toHaveLength(3);
    expect(fileRows[0]?.textContent).toContain("Managed");
    expect(fileRows[0]?.textContent).toContain("Not present");
    expect(fileRows[1]?.textContent).toContain("Exists");
    expect(fileRows[2]?.textContent).toContain("Claude Code");

    const deny = screen.getByRole("list", { name: "Deny rules" });
    expect(deny.textContent).toContain("Read(./secrets/**)");
    expect(deny.textContent).toContain("Project");
    expect(screen.getByRole("list", { name: "Ask rules" }).textContent).toContain(
      "Bash(git push:*)"
    );
    expect(screen.getByRole("list", { name: "Allow rules" }).textContent).toContain(
      "Bash(npm test:*)"
    );

    // Strongest decision first, regardless of runtime order.
    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent ?? "");
    const at = (title: string): number => headings.findIndex((text) => text.endsWith(title));
    expect(at("Deny (1)")).toBeGreaterThanOrEqual(0);
    expect(at("Deny (1)")).toBeLessThan(at("Ask (1)"));
    expect(at("Ask (1)")).toBeLessThan(at("Allow (1)"));

    expect(screen.getByRole("list", { name: "Ignored allow rules" }).textContent).toContain(
      "Bash(rm:*)"
    );
    expect(
      screen.getByText(/Only user or managed settings may grant, so these have no effect/)
    ).toBeTruthy();
    expect(screen.getByLabelText("Default mode").textContent).toContain("Accept edits");
    expect(screen.getByRole("alert").textContent).toMatch(/Unexpected token/);
    expect(screen.getByText(/edited here/)).toBeTruthy();
    // No edit action → read-only: no add row, no remove buttons.
    expect(screen.queryByRole("group", { name: "Add permission rule" })).toBeNull();
    expect(screen.getByText("3 rules")).toBeTruthy();
  });

  it("reloads on demand", async () => {
    const actions = {
      load: vi
        .fn()
        .mockResolvedValueOnce(EMPTY_PERMISSION_RULES)
        .mockResolvedValueOnce({
          ...EMPTY_PERMISSION_RULES,
          rules: [{ raw: "Edit", decision: "ask", source: "user" }]
        })
    };
    render(<PermissionRulesSettings mode="dark" actions={actions} />);

    expect(await screen.findByText(/No permission rules/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(actions.load).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole("list", { name: "Ask rules" })).textContent).toContain("Edit");
    expect(screen.queryByRole("list", { name: "Ignored allow rules" })).toBeNull();
  });

  it("shows a load error", async () => {
    const actions = {
      load: vi
        .fn()
        .mockRejectedValue(new Error("Permission rules are not available in this runtime"))
    };
    render(<PermissionRulesSettings mode="light" actions={actions} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/not available/);
    expect(screen.queryByRole("list", { name: "Permission files" })).toBeNull();
  });

  it("adds and removes rules in editable layers and locks the rest", async () => {
    const editable: PermissionRulesView = {
      ...EMPTY_PERMISSION_RULES,
      editableLayers: [
        { source: "user", path: "/cfg/permissions.json", allowHonored: true },
        { source: "local", path: "/ws/.mokun/permissions.local.json", allowHonored: false }
      ],
      rules: [
        { raw: "Bash(rm:*)", decision: "deny", source: "user" },
        { raw: "Read(./.env)", decision: "deny", source: "project" }
      ]
    };
    const afterAdd: PermissionRulesView = {
      ...editable,
      rules: [...editable.rules, { raw: "Bash(git push:*)", decision: "ask", source: "local" }]
    };
    const edit = vi
      .fn()
      .mockResolvedValueOnce(afterAdd)
      .mockRejectedValueOnce(new Error("Not a valid permission rule"));
    render(
      <PermissionRulesSettings
        mode="light"
        actions={{ load: vi.fn().mockResolvedValue(editable), edit }}
      />
    );

    const deny = await screen.findByRole("list", { name: "Deny rules" });
    expect(within(deny).getByRole("button", { name: "Remove rule Bash(rm:*)" })).toBeTruthy();
    expect(within(deny).getAllByLabelText("Read-only rule")).toHaveLength(1);

    // An allow rule into the local layer is blocked with the reason.
    fireEvent.click(screen.getByRole("radio", { name: "Allow rule" }));
    fireEvent.click(
      screen.getByRole("radio", { name: "Write to /ws/.mokun/permissions.local.json" })
    );
    fireEvent.change(screen.getByRole("textbox", { name: "Permission rule" }), {
      target: { value: "Bash" }
    });
    expect(screen.getByRole("status").textContent).toMatch(/ignored/);
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("radio", { name: "Ask rule" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Permission rule" }), {
      target: { value: " Bash(git push:*) " }
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(edit).toHaveBeenCalledWith("add", "local", "ask", "Bash(git push:*)")
    );
    expect((await screen.findByRole("list", { name: "Ask rules" })).textContent).toContain(
      "Bash(git push:*)"
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove rule Bash(rm:*)" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("remove", "user", "deny", "Bash(rm:*)"));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Not a valid permission rule/);
  });
});

describe("a kept permission rule", () => {
  it("says the file no longer has it and removes it from its layer; a filed row stays locked", async () => {
    const view: PermissionRulesView = {
      ...EMPTY_PERMISSION_RULES,
      rules: [
        { raw: "Bash(rm *)", decision: "deny", source: "project", kept: true },
        { raw: "Write", decision: "deny", source: "project" }
      ]
    };
    const edit = vi.fn().mockResolvedValue(EMPTY_PERMISSION_RULES);
    render(
      <PermissionRulesSettings
        mode="light"
        actions={{ load: vi.fn().mockResolvedValue(view), edit }}
      />
    );
    const rows = within(await screen.findByRole("list", { name: "Deny rules" })).getAllByRole(
      "listitem"
    );
    expect(rows[0]!.textContent).toContain("No longer in the project's file, still applies on");
    expect(rows[1]!.textContent).not.toContain("No longer in the project's file");
    expect(within(rows[1]!).queryByRole("button")).toBeNull();
    fireEvent.click(within(rows[0]!).getByRole("button"));
    await waitFor(() =>
      expect(edit).toHaveBeenCalledWith("remove", "project", "deny", "Bash(rm *)")
    );
  });
});
