// @vitest-environment jsdom
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { useSearchPalette, type SearchPaletteInput } from "./use-search-palette.js";

const chat = { kind: "chat", id: "s1", title: "Garden plan", subtitle: "", modifiedAt: 1 };

function setup() {
  const executeRaw = vi.fn(async (_method: string, _params: Record<string, unknown>) => ({
    kind: "ok" as const,
    result: { query: "", chats: [chat], projects: [], artifacts: [] }
  }));
  const setSessionArchived = vi.fn(async () => true);
  const input = {
    theme: "light",
    chatStore: { executeRaw } as unknown as ChatStore,
    view: { connection: "ready" } as unknown as ShellChatView,
    commands: { setSessionArchived },
    shell: { surface: "chat", designTab: false },
    workspaceLabel: "Garden",
    platform: "macos"
  } as unknown as SearchPaletteInput;
  let open: () => void = () => {};
  function Harness() {
    const surface = useSearchPalette(input);
    useEffect(() => {
      open = () => surface.open();
    });
    return <>{surface.node}</>;
  }
  render(<Harness />);
  return { executeRaw, setSessionArchived, open: () => act(() => open()) };
}

describe("archiving from the palette", () => {
  it("archives the selected chat with Cmd+Backspace, offers Undo and asks the runtime again", async () => {
    const { executeRaw, setSessionArchived, open } = setup();
    open();
    await screen.findByText("Garden plan");
    const field = screen.getByRole("combobox");
    fireEvent.keyDown(field, { key: "Backspace", metaKey: true });
    await waitFor(() => expect(setSessionArchived).toHaveBeenCalledWith("s1", true));
    await screen.findByText("“Garden plan” archived");
    // One listing for the opening, one after the archiving; the second asks for a fresh runtime snapshot.
    const listings = () =>
      executeRaw.mock.calls.filter(([method]) => method === "searchEverything");
    await waitFor(() => expect(listings()).toHaveLength(2));
    expect(listings()[1]?.[1]).toMatchObject({ fresh: true });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(setSessionArchived).toHaveBeenLastCalledWith("s1", false));
    await waitFor(() => expect(screen.queryByText("“Garden plan” archived")).toBeNull());
  });
});
