import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultSettings, getSessionsDir, loadSession, saveSession } from "../agent/theme.js";

const previousHome = process.env.HOME;

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-generation-");
  await mkdir(getSessionsDir(), { recursive: true });
});

afterEach(() => {
  vi.resetModules();
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

describe("transcript cache across a peer's delete and re-create", () => {
  it("serves the re-created chat, not the cached transcript of the deleted one", async () => {
    saveSession(
      "shared-id",
      { messages: [{ role: "user", text: "first generation", createdAt: 1 }] },
      defaultSettings,
      "/tmp/generation-project"
    );
    expect(loadSession("shared-id")?.messages[0]?.text).toBe("first generation");

    // A second module graph is a peer process: it shares the database but not our cache.
    vi.resetModules();
    const peer = await import("../agent/theme.js");
    await peer.deleteSession("shared-id");
    peer.saveSession(
      "shared-id",
      { messages: [{ role: "user", text: "second generation", createdAt: 2 }] },
      peer.defaultSettings,
      "/tmp/generation-project"
    );

    expect(loadSession("shared-id")?.messages[0]?.text).toBe("second generation");
  });
});
