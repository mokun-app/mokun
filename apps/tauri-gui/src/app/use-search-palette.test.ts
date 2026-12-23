import { describe, expect, it, vi } from "vitest";
import { chooseOwnRow, runPaletteCommand, type SearchPaletteInput } from "./use-search-palette.js";

function input(surface: "chat" | "code") {
  const openAgents = vi.fn();
  const toChatTab = vi.fn();
  const openArchive = vi.fn();
  const current = {
    shell: { surface, designTab: false },
    destinations: { openAgents },
    toChatTab,
    openArchive
  } as unknown as SearchPaletteInput;
  return { current, openAgents, toChatTab, openArchive };
}

describe("runPaletteCommand agents", () => {
  it("switches to the Chat tab, then opens the Agents page", () => {
    const { current, openAgents, toChatTab } = input("chat");
    runPaletteCommand("agents", current);
    expect(toChatTab).toHaveBeenCalledOnce();
    expect(openAgents).toHaveBeenCalledOnce();
  });

  it("stays on the Code tab, whose Agents page is its own", () => {
    const { current, openAgents, toChatTab } = input("code");
    runPaletteCommand("agents", current);
    expect(toChatTab).not.toHaveBeenCalled();
    expect(openAgents).toHaveBeenCalledOnce();
  });
});

describe("runPaletteCommand archive", () => {
  it("hands the tab switch to the shared Archive opener", () => {
    const { current, openArchive, toChatTab } = input("code");
    runPaletteCommand("archive", current);
    expect(openArchive).toHaveBeenCalledOnce();
    expect(toChatTab).not.toHaveBeenCalled();
  });
});

describe("Ask Mokun", () => {
  it("has a refused start hand the query back, since the palette is gone", () => {
    const startChat = vi.fn(async () => {});
    const current = {
      destinations: { leave: vi.fn() },
      commands: { startChat }
    } as unknown as SearchPaletteInput;
    chooseOwnRow({ group: "ask", query: "why is it red" } as never, current);
    expect(startChat).toHaveBeenCalledWith({
      text: "why is it red",
      staged: [],
      returnToDraft: true
    });
  });
});
