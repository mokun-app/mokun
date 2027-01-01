import { describe, expect, it, vi } from "vitest";
import { openComposerPage } from "./open-composer-page.js";

function targets() {
  return {
    commands: { createSession: vi.fn().mockResolvedValue(undefined) },
    dialogs: { presentCustomize: vi.fn() },
    destinations: {
      commands: { leave: vi.fn(), openAgents: vi.fn() },
      searchPalette: { toggle: vi.fn() }
    }
  };
}

describe("openComposerPage", () => {
  it("starts a new chat for /clear and leaves the one on screen alone", () => {
    const to = targets();
    openComposerPage("new-chat", to);
    expect(to.destinations.commands.leave).toHaveBeenCalledOnce();
    expect(to.commands.createSession).toHaveBeenCalledWith();
  });

  it("opens the search for /resume, the agents page, and a project page for the rest", () => {
    const to = targets();
    openComposerPage("find-chat", to);
    openComposerPage("agents", to);
    openComposerPage("memory", to);
    expect(to.destinations.searchPalette.toggle).toHaveBeenCalledOnce();
    expect(to.destinations.commands.openAgents).toHaveBeenCalledOnce();
    expect(to.dialogs.presentCustomize).toHaveBeenCalledExactlyOnceWith("memory");
  });
});
