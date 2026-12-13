// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OpenSourceLicensesCard } from "./OpenSourceLicenses.js";

const bridge = vi.hoisted(() => ({
  licensesInfo: vi.fn(),
  licensesPage: vi.fn(),
  searchLicenses: vi.fn()
}));
vi.mock("../../infrastructure/tauri/open-source-licenses-bridge.js", () => bridge);

const PAGES = ["Apache License\nVersion 2.0\n", "libvips\nLGPL-3.0-or-later\n"];

beforeEach(() => {
  bridge.licensesInfo.mockReset().mockResolvedValue({ available: true, chunks: PAGES.length });
  bridge.licensesPage
    .mockReset()
    .mockImplementation((index: number) => Promise.resolve(PAGES[index] ?? ""));
  bridge.searchLicenses
    .mockReset()
    .mockResolvedValue([{ chunk: 1, preview: "libvips LGPL-3.0-or-later" }]);
});

async function openDialog(): Promise<void> {
  render(<OpenSourceLicensesCard mode="light" />);
  fireEvent.click(screen.getByRole("button", { name: "View licenses…" }));
  await screen.findByRole("dialog", { name: "Open-source licenses" });
}

describe("OpenSourceLicensesCard", () => {
  it("shows the first page, pages forward and jumps to the page of a search hit", async () => {
    await openDialog();
    await waitFor(() =>
      expect(
        screen.getByLabelText("Open-source licenses", { selector: "pre" }).textContent
      ).toContain("Apache License")
    );
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Previous page" })).toHaveProperty("disabled", true);

    fireEvent.change(screen.getByLabelText("Search licenses"), { target: { value: "libvips" } });
    const hit = await screen.findByRole("button", { name: /Page 2: libvips/ });
    expect(bridge.searchLicenses).toHaveBeenCalledWith("libvips");
    fireEvent.click(hit);
    await waitFor(() => expect(screen.getByText("Page 2 of 2")).toBeTruthy());
    expect(bridge.licensesPage).toHaveBeenLastCalledWith(1);
    expect(screen.getByRole("button", { name: "Next page" })).toHaveProperty("disabled", true);
  });

  it("says so when the build carries no license list", async () => {
    bridge.licensesInfo.mockResolvedValue({ available: false, chunks: 0 });
    await openDialog();
    expect((await screen.findByRole("status")).textContent).toContain("License list not included");
    expect(bridge.licensesPage).not.toHaveBeenCalled();
  });
});
