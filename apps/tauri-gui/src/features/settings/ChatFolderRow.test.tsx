// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatFolderRow } from "./ChatFolderRow.js";

const bridge = vi.hoisted(() => ({
  desktopBridgeAvailable: vi.fn(() => true),
  pickDirectory: vi.fn()
}));
vi.mock("../../infrastructure/tauri/desktop-bridge.js", () => bridge);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ChatFolderRow", () => {
  it("stores the picked folder as the chat folder", async () => {
    bridge.pickDirectory.mockResolvedValue({
      grantId: "g1",
      name: "Chats",
      displayPath: "D:\\Invented\\Chats"
    });
    const update = vi.fn();
    render(<ChatFolderRow mode="light" settings={{}} update={update} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({
        sessionPath: "D:\\Invented\\Chats",
        sessionAutoSave: true
      })
    );
    expect(bridge.pickDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "chatFolder" })
    );
  });

  it("leaves the setting alone when the picker is cancelled and offers the default for a custom folder", async () => {
    bridge.pickDirectory.mockResolvedValue(null);
    const update = vi.fn();
    render(
      <ChatFolderRow
        mode="light"
        settings={{ sessionPath: "D:\\Invented\\Chats", sessionAutoSave: true }}
        update={update}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose…" }));
    await waitFor(() => expect(bridge.pickDirectory).toHaveBeenCalled());
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Use default" }));
    expect(update).toHaveBeenCalledWith({ sessionPath: "", sessionAutoSave: false });
  });
});
