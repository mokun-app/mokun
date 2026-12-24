// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BackupSettings } from "./BackupSettings.js";

describe("BackupSettings", () => {
  it("protects the export with a password by default and only exports once it is confirmed", async () => {
    const exportBackup = vi.fn().mockResolvedValue({ success: true });
    const importBackup = vi.fn().mockResolvedValue({ success: true });
    render(
      <BackupSettings mode="light" device="this PC" actions={{ exportBackup, importBackup }} />
    );
    expect(screen.getByRole("region", { name: "Local backup" })).toBeTruthy();

    const exportButton = screen.getByRole("button", { name: /Export Mokun data/i });
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Backup password"), {
      target: { value: "correct horse" }
    });
    fireEvent.change(screen.getByLabelText("Repeat password"), {
      target: { value: "correct hors" }
    });
    expect(screen.getByText("The passwords do not match.")).toBeTruthy();
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Repeat password"), {
      target: { value: "correct horse" }
    });

    fireEvent.click(screen.getByLabelText("Include app logs"));
    fireEvent.click(exportButton);
    await waitFor(() =>
      expect(exportBackup).toHaveBeenCalledWith({
        includeLogs: true,
        includeTraces: false,
        includeLsp: false,
        password: "correct horse"
      })
    );
    await waitFor(() => expect(screen.getByText("Backup saved")).toBeTruthy());
    expect((screen.getByLabelText("Backup password") as HTMLInputElement).value).toBe("");
  });

  it("exports without a password when protection is switched off, and says what that removes", async () => {
    const exportBackup = vi.fn().mockResolvedValue({ success: true });
    render(
      <BackupSettings
        mode="light"
        device="this PC"
        actions={{ exportBackup, importBackup: vi.fn() }}
      />
    );
    fireEvent.click(screen.getByLabelText("Protect with a password"));
    expect(screen.getByText(/looks like a key or token is replaced/)).toBeTruthy();
    expect(screen.queryByLabelText("Backup password")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Export Mokun data/i }));
    await waitFor(() =>
      expect(exportBackup).toHaveBeenCalledWith({
        includeLogs: false,
        includeTraces: false,
        includeLsp: false
      })
    );
  });

  it("asks for the password of a protected backup and retries with it", async () => {
    const importBackup = vi
      .fn()
      .mockResolvedValueOnce({ success: false, errorCode: "password_required", error: "x" })
      .mockResolvedValueOnce({ success: true });
    render(
      <BackupSettings
        mode="light"
        device="this PC"
        actions={{ exportBackup: vi.fn(), importBackup }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Import \(merge\)/i }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("password protected")
    );
    fireEvent.change(screen.getByLabelText("Password of this backup"), {
      target: { value: "open sesame" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Import \(merge\)/i }));
    await waitFor(() => expect(importBackup).toHaveBeenLastCalledWith("merge", "open sesame"));
    await waitFor(() => expect(screen.queryByLabelText("Password of this backup")).toBeNull());
  });

  it("asks before the replace import before running it and surfaces failures", async () => {
    const exportBackup = vi.fn();
    const importBackup = vi.fn().mockResolvedValue({ success: false, error: "bad zip" });
    render(
      <BackupSettings mode="light" device="this PC" actions={{ exportBackup, importBackup }} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Import replace" }));
    expect(importBackup).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Replace" })
    );
    await waitFor(() => expect(importBackup).toHaveBeenCalledWith("replace", undefined));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("bad zip"));
  });

  it("disables every action without a desktop bridge", () => {
    render(<BackupSettings mode="light" device="this PC" actions={null} />);
    for (const name of [/Export Mokun data/i, /Import \(merge\)/i, "Import replace"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("says plans for unknown project folders are kept after an import", async () => {
    const importBackup = vi
      .fn()
      .mockResolvedValue({ success: true, skippedProjectRoots: ["/invented/orchard"] });
    render(
      <BackupSettings
        mode="light"
        device="this PC"
        actions={{ exportBackup: vi.fn(), importBackup }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Import \(merge\)/i }));
    await waitFor(() =>
      expect(screen.getByText(/Backup imported \(merge\)\. Task plans/)).toBeTruthy()
    );
  });

  it.each([
    [
      { unreadableChats: 2, unreadableProjects: 0, unreadableWorkplans: 1 },
      "Backup imported (merge). Could not be read and left out: 2 chats and 1 task plan."
    ],
    [{ unreadableChats: 0, unreadableProjects: 0 }, "Backup imported (merge)"]
  ])("says what a restore could not read only when something was: %o", async (counts, note) => {
    const importBackup = vi.fn().mockResolvedValue({ success: true, ...counts });
    render(
      <BackupSettings
        mode="light"
        device="this PC"
        actions={{ exportBackup: vi.fn(), importBackup }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Import \(merge\)/i }));
    expect(await screen.findByText(note)).toBeTruthy();
  });

  it("names the device, forwards the language server flag and closes the pane with the danger zone", async () => {
    const exportBackup = vi.fn().mockResolvedValue({ success: true });
    const importBackup = vi.fn().mockResolvedValue({ success: true });
    render(
      <BackupSettings
        mode="light"
        device="this PC"
        actions={{ exportBackup, importBackup }}
        after={<p>Between the cards</p>}
      />
    );
    expect(
      screen.getByText("Saves all chats, projects, memories and settings of this PC into one file.")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("switch", { name: "Protect with a password" }));
    fireEvent.click(screen.getByLabelText("Include language server data"));
    fireEvent.click(screen.getByRole("button", { name: /Export Mokun data/i }));
    await waitFor(() =>
      expect(exportBackup).toHaveBeenCalledWith({
        includeLogs: false,
        includeTraces: false,
        includeLsp: true
      })
    );
    const between = screen.getByText("Between the cards");
    const replace = screen.getByRole("button", { name: "Import replace" });
    expect(
      between.compareDocumentPosition(replace) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });
});
