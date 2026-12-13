// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OfficePackSettings } from "./OfficePackSettings.js";
import {
  officePackStateLine,
  readOfficePackStatus,
  type OfficePackStatusView
} from "../../domain/settings-extras.js";

function status(overrides: Partial<OfficePackStatusView> = {}): OfficePackStatusView {
  return {
    supported: true,
    installed: false,
    version: "26.8.0",
    downloadBytes: 219_786_895,
    diskBytes: 620_000_000,
    installing: false,
    systemSoffice: null,
    received: null,
    total: null,
    error: null,
    ...overrides
  };
}

afterEach(cleanup);

describe("OfficePackSettings", () => {
  it("shows both sizes and downloads only after the confirmation", async () => {
    const install = vi
      .fn()
      .mockResolvedValue(status({ installing: true, received: 0, total: 219_786_895 }));
    const load = vi
      .fn()
      .mockResolvedValueOnce(status())
      .mockResolvedValue(status({ installed: true }));
    render(<OfficePackSettings mode="light" actions={{ load, install, remove: vi.fn() }} />);

    expect(await screen.findByText("Not installed.")).toBeDefined();
    expect(screen.getByText("Download 220 MB · needs about 620 MB on disk")).toBeDefined();
    fireEvent.click(screen.getByText("Install…"));
    expect(install).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "LibreOffice 26.8.0 — Download 220 MB"
    );
    fireEvent.click(screen.getByText("Cancel"));
    expect(install).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Install…"));
    fireEvent.click(screen.getByText("Download and install"));
    await waitFor(() => expect(install).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Downloading… 0 %/)).toBeDefined();
    expect(
      await screen.findByText("Installed (LibreOffice 26.8.0).", {}, { timeout: 3000 })
    ).toBeDefined();
  });

  it("names the system LibreOffice with its path and offers no download", async () => {
    const load = vi
      .fn()
      .mockResolvedValue(status({ supported: false, systemSoffice: "/usr/bin/soffice" }));
    render(
      <OfficePackSettings mode="light" actions={{ load, install: vi.fn(), remove: vi.fn() }} />
    );
    expect(await screen.findByText("Uses the LibreOffice installed on this Mac.")).toBeDefined();
    expect(screen.getByText("/usr/bin/soffice")).toBeDefined();
    expect(screen.queryByText("Install…")).toBeNull();
  });

  it("reads the runtime status and words every state", () => {
    expect(readOfficePackStatus({ installed: false })).toMatchObject({
      supported: false,
      downloadBytes: 0
    });
    expect(readOfficePackStatus("nope")).toBeNull();
    expect(officePackStateLine(status({ supported: false }))).toBe(
      "No download for this Mac. Install LibreOffice yourself, for example from your system's package sources, and reopen Settings."
    );
    expect(
      officePackStateLine(status({ supported: false, systemSoffice: "/usr/bin/soffice" }))
    ).toBe("Uses the LibreOffice installed on this Mac.");
    expect(
      readOfficePackStatus({ installed: false, systemSoffice: "/usr/bin/soffice" })
    ).toMatchObject({
      systemSoffice: "/usr/bin/soffice"
    });
    expect(officePackStateLine(status({ error: "checksum" }))).toBe(
      "The last install failed: checksum"
    );
  });
});
