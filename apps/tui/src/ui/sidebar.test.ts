import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { INITIAL_CHAT_STORE_VIEW } from "../../../tauri-gui/src/application/chat-store-view.js";

import { Sidebar, SIDEBAR_WIDTH } from "./sidebar.js";

describe("the plan beside the chat", () => {
  it("counts the steps that are still meant to happen", () => {
    const todos = [
      { id: "a", content: "Read the tides", status: "completed" as const },
      { id: "b", content: "Print the table", status: "cancelled" as const },
      { id: "c", content: "Write the table", status: "pending" as const }
    ];
    const { stream } = INITIAL_CHAT_STORE_VIEW;
    const sidebar = new Sidebar({
      view: () => ({ ...INITIAL_CHAT_STORE_VIEW, stream: { ...stream, todos } }),
      title: () => "Harbour",
      folder: () => "/w/harbour",
      unusual: () => "",
      rows: () => 30,
      agents: () => [],
      openAgent: () => {},
      redraw: () => {}
    });
    const text = stripVTControlCharacters(sidebar.render(SIDEBAR_WIDTH).join("\n"));
    expect(text).toMatch(/Plan +1\/2/u);
    expect(text).not.toContain("Print the table");
  });
});
