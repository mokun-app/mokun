// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShareSetupSettings, type ShareSetupActions } from "./ShareSetupSettings.js";

function actions(overrides: Partial<ShareSetupActions> = {}): ShareSetupActions {
  return {
    listCandidates: vi.fn().mockResolvedValue({
      skills: [{ id: "deploy", name: "deploy" }],
      commands: [],
      agents: [],
      mcpServers: []
    }),
    check: vi.fn().mockResolvedValue({ success: true, status: "ready", findings: [] }),
    exportToFile: vi.fn().mockResolvedValue({ success: true, status: "written" }),
    pickAndPreview: vi.fn().mockResolvedValue(null),
    importBundle: vi.fn().mockResolvedValue({ success: true, installed: [], errors: [] }),
    ...overrides
  };
}

describe("ShareSetupSettings", () => {
  it("asks about secret findings before the save dialog opens", async () => {
    const finding = {
      id: "skill:deploy#run.sh",
      itemName: "deploy",
      kind: "skill",
      location: "run.sh",
      blocked: false,
      message: "run.sh looks secret"
    };
    const check = vi
      .fn()
      .mockResolvedValueOnce({ success: true, status: "needs_decisions", findings: [finding] })
      .mockResolvedValueOnce({ success: true, status: "ready", findings: [finding] });
    const port = actions({ check });
    render(<ShareSetupSettings mode="light" actions={port} />);

    fireEvent.click(screen.getByRole("button", { name: "Export setup…" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Export setup" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Export…" }));
    await waitFor(() => expect(screen.getByText("run.sh looks secret")).toBeTruthy());
    expect(port.exportToFile).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("radio", { name: "Leave it out" }));
    fireEvent.click(screen.getByRole("button", { name: "Export…" }));
    await waitFor(() =>
      expect(port.exportToFile).toHaveBeenCalledWith(
        expect.objectContaining({ skills: ["deploy"], hooks: false }),
        { "skill:deploy#run.sh": "exclude" }
      )
    );
  });

  it("imports only after the preview, with the preview's grant and digest", async () => {
    const pickAndPreview = vi.fn().mockResolvedValue({
      success: true,
      preview: {
        digest: "d1",
        items: [
          { id: "command:review", kind: "command", name: "review", status: "new", warnings: [] }
        ]
      },
      importGrantId: "g2"
    });
    const port = actions({ pickAndPreview });
    render(<ShareSetupSettings mode="light" actions={port} />);
    fireEvent.click(screen.getByRole("button", { name: "Import setup…" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "Import setup" })).toBeTruthy());
    expect(port.importBundle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await waitFor(() => expect(port.importBundle).toHaveBeenCalledWith("g2", "d1", [], []));
  });
});
