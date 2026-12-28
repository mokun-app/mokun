// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EMPTY_PERMISSION_RULES, type PermissionRulesView } from "../../domain/permission-rules.js";
import { PermissionRulesRow } from "./PermissionRulesRow.js";

const VIEW: PermissionRulesView = {
  ...EMPTY_PERMISSION_RULES,
  editableLayers: [
    { source: "user", path: "/cfg/permissions.json", allowHonored: true },
    { source: "local", path: "/ws/.mokun/permissions.local.json", allowHonored: false }
  ],
  files: [{ path: "/ws/.mokun/permissions.json", source: "project", exists: true }],
  rules: [
    { raw: "Bash(npm test *)", decision: "allow", source: "user" },
    { raw: "Read(./secrets/**)", decision: "deny", source: "project" },
    { raw: "Bash(git push *)", decision: "ask", source: "local" }
  ],
  ignoredAllowRules: ["Bash(rm *)"],
  defaultMode: "accept-edits"
};

async function open(view: PermissionRulesView, level: "app" | "code", edit = vi.fn()) {
  render(
    <PermissionRulesRow
      mode="light"
      level={level}
      actions={{ load: vi.fn().mockResolvedValue(view), edit }}
    />
  );
  const row = screen.getByRole("button", { name: /Permission rules/ });
  fireEvent.click(row);
  return { row, edit };
}

describe("PermissionRulesRow", () => {
  it("shows each level only its own rules", async () => {
    const { row } = await open(VIEW, "code");
    const list = await screen.findByRole("list");
    expect(row.textContent).toContain("3");
    const lines = within(list).getAllByRole("listitem");
    expect(lines.map((line) => line.textContent)).toEqual([
      expect.stringContaining("Read(./secrets/**)"),
      expect.stringContaining("Bash(git push *)"),
      expect.stringContaining("Bash(rm *)")
    ]);
    // A rule that lives in a file edited elsewhere is locked.
    expect(within(lines[0]!).queryByRole("button")).toBeNull();
    expect(within(lines[1]!).getByRole("button")).toBeTruthy();
  });

  it("shows the app its rules and the default mode, without a project's", async () => {
    await open(VIEW, "app");
    expect((await screen.findByRole("list")).textContent).toContain("Bash(npm test *)");
    expect(screen.queryByText("Bash(git push *)")).toBeNull();
    expect(screen.getByText("Accept edits")).toBeTruthy();
  });

  it("adds a rule to the project's own layer, which cannot allow", async () => {
    const edit = vi.fn().mockResolvedValue(VIEW);
    await open(VIEW, "code", edit);
    fireEvent.click(await screen.findByRole("button", { name: /^Kind/ }));
    expect(screen.queryByRole("menuitemradio", { name: "Allow" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Ask" }));
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: " Bash(curl *) " } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(edit).toHaveBeenCalledWith("add", "local", "ask", "Bash(curl *)"));
  });

  it("removes a rule its file no longer holds, and says why the runtime refused", async () => {
    const kept: PermissionRulesView = {
      ...VIEW,
      ignoredAllowRules: [],
      rules: [{ raw: "Bash(rm *)", decision: "deny", source: "project", kept: true }]
    };
    const edit = vi.fn().mockRejectedValue(new Error("Not a valid permission rule"));
    await open(kept, "code", edit);
    const line = within(await screen.findByRole("list")).getByRole("listitem");
    expect(line.textContent).toContain("No longer in its file, still applies on");
    fireEvent.click(within(line).getByRole("button"));
    await waitFor(() =>
      expect(edit).toHaveBeenCalledWith("remove", "project", "deny", "Bash(rm *)")
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Not a valid permission rule");
  });

  it("names a broken rules file while it is closed", async () => {
    render(
      <PermissionRulesRow
        mode="dark"
        level="code"
        actions={{
          load: vi
            .fn()
            .mockResolvedValue({ ...VIEW, errors: ["/ws/permissions.json: Unexpected token"] }),
          edit: vi.fn()
        }}
      />
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Unexpected token");
  });
});
