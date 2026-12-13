// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  readBrowserCookieAnswer,
  type BrowserCookieParams
} from "../../domain/browser-cookie-import.js";
import { BrowserCookieImportDialog } from "./BrowserCookieImportDialog.js";

function fakePort(overrides: Partial<Record<BrowserCookieParams["action"], unknown>> = {}) {
  const answers: Record<string, unknown> = {
    sources: {
      success: true,
      sources: [
        {
          id: "chrome:Default",
          browser: "chrome",
          browserName: "Google Chrome",
          profileName: "Mein Chrome"
        }
      ],
      status: { persist: false, persistAvailable: true, cookies: 0, sites: 0 }
    },
    scan: {
      success: true,
      token: "t1",
      sites: [
        { site: "github.com", cookies: 4 },
        { site: "bank.com", cookies: 2 }
      ],
      unreadable: 0
    },
    import: { success: true, imported: { cookies: 4, sites: 1 } },
    dismiss: { success: true },
    ...overrides
  };
  const cookies = vi.fn(async (params: BrowserCookieParams) =>
    readBrowserCookieAnswer(answers[params.action])
  );
  return { cookies };
}

describe("BrowserCookieImportDialog", () => {
  it("imports only the websites the user chose, with stay-signed-in", async () => {
    const port = fakePort();
    const onClose = vi.fn();
    render(<BrowserCookieImportDialog mode="light" port={port} onClose={onClose} />);
    await screen.findByText("Google Chrome — Mein Chrome");
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByText("github.com");
    expect(
      (screen.getByRole("button", { name: "Import 0 websites" }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(screen.getAllByRole("checkbox")[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Import 1 website" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(true));
    expect(port.cookies).toHaveBeenCalledWith({
      action: "import",
      token: "t1",
      sites: ["github.com"],
      persist: true
    });
    expect(port.cookies).not.toHaveBeenCalledWith({ action: "dismiss" });
  });

  it("answers the offer on Not now", async () => {
    const port = fakePort();
    const onClose = vi.fn();
    render(<BrowserCookieImportDialog mode="light" port={port} onClose={onClose} />);
    await screen.findByText("Google Chrome — Mein Chrome");
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(port.cookies).toHaveBeenCalledWith({ action: "dismiss" });
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it("shows the runtime's refusal and stays on the browser step", async () => {
    const port = fakePort({
      scan: { success: false, code: "keychain_denied", error: "The keyring stayed locked." }
    });
    render(<BrowserCookieImportDialog mode="light" port={port} onClose={vi.fn()} />);
    await screen.findByText("Google Chrome — Mein Chrome");
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The keyring stayed locked.");
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });
});
