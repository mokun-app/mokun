import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultSettings, saveSession } from "@mokun/runtime";
import { parseSessionExportArgs, runSessionExportCommand } from "./session-export.js";

const previousHome = process.env.HOME;

afterEach(() => {
  vi.restoreAllMocks();
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

describe("parseSessionExportArgs", () => {
  const cwd = "/work";

  it("never reads the value of --out as the session id", () => {
    expect(parseSessionExportArgs(["--out", "/tmp/dump", "chat-1"], cwd)).toMatchObject({
      id: "chat-1",
      outDir: "/tmp/dump"
    });
    expect(parseSessionExportArgs(["chat-1", "--out", "dump"], cwd)).toMatchObject({
      id: "chat-1",
      outDir: "/work/dump"
    });
    expect(parseSessionExportArgs(["--out=dump", "chat-1"], cwd).id).toBe("chat-1");
  });

  it("keeps the flags independent of the id", () => {
    expect(parseSessionExportArgs(["--all", "--with-traces", "--out", "x"], cwd)).toMatchObject({
      id: undefined,
      all: true,
      withTraces: true
    });
  });
});

describe("mokun session export", () => {
  it("exports the named session into --out placed before the id", async () => {
    process.env.HOME = await makeTempDir("mokun-session-export-");
    saveSession(
      "export-me",
      { messages: [{ role: "user", text: "hello export", createdAt: 1 }] },
      defaultSettings
    );
    const out = path.join(await makeTempDir("mokun-export-out-"), "dump");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const code = await runSessionExportCommand(["--out", out, "export-me"]);
    expect(code).toBe(0);
    expect(existsSync(out)).toBe(true);
    expect(readdirSync(out).some((name) => name.startsWith("export-me-"))).toBe(true);
  });
});
