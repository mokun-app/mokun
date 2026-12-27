import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultSettings, saveSession } from "@mokun/runtime";
import { makeTempDir } from "@mokun/core/test-support";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { setupSessionSearch } from "./session-search-wiring.js";

afterEach(() => vi.unstubAllEnvs());

describe("chat search over a linked answer", () => {
  it("reads the answer as authored: no link address is found or shown", async () => {
    vi.stubEnv("HOME", await makeTempDir("mokun-search-wiring-home-"));
    saveSession(
      "kites",
      {
        messages: [
          { id: "u", order: 1, role: "user", text: "how do they fly", createdAt: 1 },
          {
            id: "a",
            order: 2,
            role: "assistant",
            text: "Lift [1](<https://zephyr.example/guide>).",
            modelText: "Lift [1].",
            createdAt: 2
          }
        ]
      },
      defaultSettings,
      await makeTempDir("mokun-search-wiring-root-")
    );
    const ctx = { configDir: "", isChatMode: false } as GuiRuntimeContext;
    setupSessionSearch(ctx);
    const sessions = [{ id: "kites", messageCount: 2 }];
    const search = (query: string) => ctx.sessionSearchService.search(query, 5, { sessions });

    expect(await search("zephyr")).toEqual([]);
    expect((await search("Lift"))[0]?.snippet).toContain("Lift [1].");
    expect(ctx.sessionSearchService.previewOf(sessions[0]!)).not.toContain("zephyr");
  });
});
