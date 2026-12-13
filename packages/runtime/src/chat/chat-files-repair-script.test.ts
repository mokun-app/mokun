import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { getSessionsDir, saveSession } from "../agent/session-store.js";
import { defaultSettings } from "../agent/theme.js";

const script = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../scripts/chat-files-repair.mjs"
);
const previousHome = process.env.HOME;

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

function touch(file: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, "data");
}

describe("scripts/chat-files-repair.mjs", () => {
  it("treats a chat that only lives in sessions.db as alive when pruning orphans", async () => {
    process.env.HOME = await makeTempDir("mokun-repair-");
    const configDir = path.dirname(getSessionsDir());
    saveSession(
      "db-only-chat",
      { messages: [{ role: "user", text: "make a report", createdAt: 1 }] },
      defaultSettings,
      path.join(configDir, "Chat Workspace")
    );
    const chats = path.join(configDir, "Chat Workspace", "chats");
    touch(path.join(chats, "db-only-chat", "artifacts", "report", "index.html"));
    touch(path.join(chats, "deleted-chat", "artifacts", "old", "index.html"));

    execFileSync(
      process.execPath,
      [script, "--config-dir", configDir, "--apply", "--prune-orphans"],
      { encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } }
    );

    expect(existsSync(path.join(chats, "db-only-chat", "artifacts", "report", "index.html"))).toBe(
      true
    );
    expect(existsSync(path.join(chats, "deleted-chat"))).toBe(false);
  });
});
