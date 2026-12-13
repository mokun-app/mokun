// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AdvancedSettingsExtras } from "./AdvancedSettingsExtras.js";
import { PROJECT_HOOKS_TEMPLATE, ProjectHooksSettings } from "./ProjectHooksSettings.js";

vi.mock("../../infrastructure/export/download-file.js", () => ({
  saveTextFile: vi.fn().mockResolvedValue("saved")
}));

describe("AdvancedSettingsExtras", () => {
  it("exports redacted settings and resets after confirming in an alert", async () => {
    const { saveTextFile } = await import("../../infrastructure/export/download-file.js");
    const actions = {
      load: vi.fn().mockResolvedValue({ providerApiKey: "secret", maxTurns: 9 }),
      importSettings: vi.fn().mockResolvedValue(undefined),
      reset: vi.fn().mockResolvedValue({ maxTurns: 1 })
    };
    render(<AdvancedSettingsExtras mode="light" actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /Export Settings/i }));
    await waitFor(() => expect(saveTextFile).toHaveBeenCalled());
    const exported = vi.mocked(saveTextFile).mock.calls[0]?.[0];
    expect(exported?.content).toContain('"providerApiKey": ""');
    expect(exported?.content).not.toContain("secret");

    fireEvent.click(screen.getByRole("button", { name: /Reset settings to defaults/i }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Reset" }));
    await waitFor(() => expect(actions.reset).toHaveBeenCalled());
    expect((await screen.findByRole("status")).textContent).toMatch(/reset to defaults/i);
  });
});

describe("ProjectHooksSettings", () => {
  it("loads hooks, inserts the template, and saves JSON", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue({ path: "/ws/.mokun/hooks.json", json: "{}" }),
      save: vi.fn().mockResolvedValue({
        path: "/ws/.mokun/hooks.json",
        json: PROJECT_HOOKS_TEMPLATE
      }),
      trustImported: vi.fn()
    };
    render(<ProjectHooksSettings mode="light" actions={actions} />);
    await waitFor(() => expect(actions.load).toHaveBeenCalled());
    expect(screen.getByTitle("/ws/.mokun/hooks.json")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Insert template/i }));
    const editor = screen.getByLabelText("Project hooks JSON");
    expect((editor as HTMLTextAreaElement).value).toContain("PreToolUse");

    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(actions.save).toHaveBeenCalled());
    expect(actions.save.mock.calls[0]?.[0]).toContain("PreToolUse");
    expect((await screen.findByRole("status")).textContent).toMatch(/Hooks saved/i);
  });
});

describe("ProjectHooksSettings consent", () => {
  it("says an unapproved hooks file does not run and that Save approves it", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue({
        path: "/ws/.mokun/hooks.json",
        json: "{}",
        trust: { state: "untrusted" }
      }),
      save: vi.fn().mockResolvedValue({
        path: "/ws/.mokun/hooks.json",
        json: "{}",
        trust: { state: "trusted" }
      }),
      trustImported: vi.fn()
    };
    render(<ProjectHooksSettings mode="light" actions={actions} />);
    expect((await screen.findByRole("status")).textContent).toMatch(/Not approved/i);

    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => expect(actions.save).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toMatch(/saved and approved/i)
    );
  });
});

describe("ProjectHooksSettings imported Claude hooks", () => {
  const IMPORTED_JSON = '{\n  "enabled": true,\n  "hooks": { "Stop": [] }\n}';
  const untrustedPayload = {
    path: "/ws/.mokun/hooks.json",
    json: "{}",
    trust: { state: "inactive" as const },
    imported: {
      sources: ["/Users/me/.claude/settings.json", "/ws/.claude/settings.local.json"],
      json: IMPORTED_JSON,
      trust: { state: "untrusted" as const, hooksHash: "sha256:shown" }
    }
  };

  it("lists the sources and read-only JSON, and approves exactly the shown hash", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue(untrustedPayload),
      save: vi.fn(),
      trustImported: vi.fn().mockResolvedValue({
        ...untrustedPayload,
        imported: {
          ...untrustedPayload.imported,
          trust: { state: "trusted" as const, hooksHash: "sha256:shown" }
        }
      })
    };
    render(<ProjectHooksSettings mode="light" actions={actions} />);

    const section = await screen.findByRole("region", { name: "Imported from Claude Code" });
    expect(section.textContent).toContain("/Users/me/.claude/settings.json");
    expect(section.textContent).toContain("/ws/.claude/settings.local.json");
    expect(section.textContent).toContain("Not approved");
    const viewer = screen.getByLabelText("Imported hooks JSON (read-only)") as HTMLTextAreaElement;
    expect(viewer.readOnly).toBe(true);
    expect(viewer.value).toBe(IMPORTED_JSON);

    fireEvent.click(screen.getByRole("button", { name: /Approve imported hooks/i }));
    await waitFor(() => expect(actions.trustImported).toHaveBeenCalledWith("sha256:shown"));
    await waitFor(() => expect(section.textContent).toContain("Imported hooks approved."));
    expect(section.textContent).toContain("Approved");
    expect(screen.queryByRole("button", { name: /Approve imported hooks/i })).toBeNull();
  });

  it("shows the changed-files error and reloads the imported config", async () => {
    const changedOnDisk = {
      ...untrustedPayload,
      imported: {
        ...untrustedPayload.imported,
        json: '{ "enabled": true }',
        trust: { state: "changed" as const, hooksHash: "sha256:new" }
      }
    };
    const actions = {
      load: vi.fn().mockResolvedValueOnce(untrustedPayload).mockResolvedValueOnce(changedOnDisk),
      save: vi.fn(),
      trustImported: vi
        .fn()
        .mockRejectedValue(
          new Error("The imported hooks changed since they were shown — review them again.")
        )
    };
    render(<ProjectHooksSettings mode="light" actions={actions} />);

    fireEvent.click(await screen.findByRole("button", { name: /Approve imported hooks/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/review them again/);
    await waitFor(() => expect(actions.load).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Imported hooks JSON (read-only)") as HTMLTextAreaElement).value
      ).toBe('{ "enabled": true }')
    );
    expect(screen.getByRole("region", { name: "Imported from Claude Code" }).textContent).toContain(
      "Changed"
    );
  });

  it("renders no imported section when the runtime sends none", async () => {
    const actions = {
      load: vi.fn().mockResolvedValue({ path: "/ws/.mokun/hooks.json", json: "{}" }),
      save: vi.fn(),
      trustImported: vi.fn()
    };
    render(<ProjectHooksSettings mode="light" actions={actions} />);
    await waitFor(() => expect(actions.load).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "Imported from Claude Code" })).toBeNull();
  });
});
