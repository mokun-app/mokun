// @vitest-environment jsdom
import { useEffect } from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import {
  useSearchPalette,
  type SearchPaletteInput,
  type SearchPaletteSurface
} from "./use-search-palette.js";

function setup(surface: "code" | "chat") {
  const found = {
    success: true,
    files: [
      { path: "src/beds.ts", matches: [{ line: 7, text: "  sow(beans);", ranges: [[6, 11]] }] }
    ],
    matchCount: 1
  };
  const executeRaw = vi.fn(async (method: string, _params: Record<string, unknown>) => ({
    kind: "ok" as const,
    result:
      method === "searchWorkspaceText"
        ? found
        : { query: "", chats: [], projects: [], artifacts: [] }
  }));
  const openEditorFile = vi.fn();
  const input = {
    theme: "light",
    chatStore: {
      executeRaw,
      getSnapshot: () => ({ stream: { workingCopyRoot: null, sessionId: null } })
    } as unknown as ChatStore,
    view: {
      connection: "ready",
      stream: { workspaceRoot: "/Users/me/garden" }
    } as unknown as ShellChatView,
    commands: {},
    shell: { surface, designTab: false },
    workspaceLabel: "garden",
    settingsCategories: [],
    workbench: { workspaceFiles: { openEditorFile } },
    platform: "macos"
  } as unknown as SearchPaletteInput;
  let palette: SearchPaletteSurface | null = null;
  function Harness() {
    const current = useSearchPalette(input);
    useEffect(() => {
      palette = current;
    });
    return <>{current.node}</>;
  }
  render(<Harness />);
  return { executeRaw, openEditorFile, openFind: () => act(() => palette?.openFind()) };
}

describe("the palette's In files tab", () => {
  it("opens on it in code mode, lists matching lines and opens one at its line", async () => {
    const { executeRaw, openEditorFile, openFind } = setup("code");
    openFind();
    expect(screen.getByRole("tab", { name: "In files" }).getAttribute("aria-selected")).toBe(
      "true"
    );
    expect(screen.queryByRole("radiogroup")).toBeNull();
    const field = screen.getByRole("combobox");
    expect(field.getAttribute("placeholder")).toBe("Search in files");
    fireEvent.change(field, { target: { value: "beans" } });
    await screen.findByText("src/beds.ts:7");
    expect(screen.getByText("beans").tagName).toBe("MARK");
    expect(executeRaw).toHaveBeenCalledWith("searchWorkspaceText", { query: "beans", limit: 50 });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(openEditorFile).toHaveBeenCalledWith("src/beds.ts", { line: 7 });
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
  });

  it("is not offered outside code mode, where Find keeps the workspace's chats", () => {
    const { openFind } = setup("chat");
    openFind();
    expect(screen.queryByRole("tab", { name: "In files" })).toBeNull();
    expect(screen.getByRole("radio", { name: "garden" }).getAttribute("aria-checked")).toBe("true");
  });
});
