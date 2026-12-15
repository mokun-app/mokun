// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const openExternalUrl = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../../infrastructure/tauri/desktop-bridge.js", async (original) => ({
  ...(await original<object>()),
  openExternalUrl
}));
vi.mock("../../infrastructure/tauri/tauri-transport.js", async (original) => ({
  ...(await original<object>()),
  isTauriRuntime: () => true
}));

import { UpdateNotesDialog } from "./UpdateNotesDialog.js";

const NOTES = [
  "A calmer start, and fixes for two long-standing annoyances.",
  "",
  "## New",
  "",
  "- **Quick open:** jump to any file from the keyboard.",
  "- **Themes:** a [theme guide](https://example.com/themes) is included.",
  "",
  "## Fixed",
  "",
  "- Opening an empty folder no longer shows a stale list."
].join("\n");

function open() {
  const onRestart = vi.fn();
  const onLater = vi.fn();
  render(
    <UpdateNotesDialog
      mode="light"
      version="1.1.0"
      notes={NOTES}
      onRestart={onRestart}
      onLater={onLater}
    />
  );
  return { onRestart, onLater };
}

describe("UpdateNotesDialog", () => {
  it("titles the dialog with the version and renders the notes as elements", () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "Mokun 1.1.0 is ready" });
    expect(dialog.querySelectorAll("h2, h3").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByRole("heading", { name: "New" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Fixed" })).toBeTruthy();
    expect(dialog.querySelectorAll("li")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "theme guide" })).toBeTruthy();
    expect(dialog.textContent).not.toContain("##");
    expect(dialog.textContent).not.toContain("**");
  });

  it("opens a link of the notes in the user's browser", () => {
    open();
    fireEvent.click(screen.getByRole("link", { name: "theme guide" }));
    expect(openExternalUrl).toHaveBeenCalledWith("https://example.com/themes");
  });

  it("offers Restart and Later", () => {
    const { onRestart, onLater } = open();
    fireEvent.click(screen.getByRole("button", { name: "Restart" }));
    expect(onRestart).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    expect(onLater).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onLater).toHaveBeenCalledTimes(2);
  });
});
