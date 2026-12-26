import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";

import {
  defaultSettings,
  deleteSession,
  getSessionsDir,
  listSessions,
  renameSession
} from "../agent/theme.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("session list performance", () => {
  it("lists large chat histories from metadata without a startup-scale pause", async () => {
    const previousHome = process.env.HOME;
    const home = await makeTempDir("mokun-home-");
    process.env.HOME = home;
    const sessionsDir = getSessionsDir();
    await mkdir(sessionsDir, { recursive: true });
    const workspaceRoot = path.join(home, "Project");
    const bigText = "x".repeat(20_000);
    const messages = Array.from({ length: 600 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      text: bigText,
      createdAt: index + 1
    }));
    await writeFile(
      path.join(sessionsDir, "large.json"),
      JSON.stringify({
        schemaVersion: 1,
        data: {
          id: "large",
          title: "Large history",
          workspaceRoot,
          projectName: "Project",
          settings: defaultSettings,
          createdAt: 1,
          updatedAt: 2,
          messages
        }
      })
    );

    const started = performance.now();
    const sessions = listSessions(workspaceRoot);
    const elapsed = performance.now() - started;
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;

    expect(sessions[0]?.id).toBe("large");
    expect(sessions[0]?.messageCount).toBe(300);
    expect(elapsed).toBeLessThan(1_500);
  });

  it("serves repeated listings from the database after one import pass", async () => {
    const previousHome = process.env.HOME;
    const home = await makeTempDir("mokun-home-corpus-");
    process.env.HOME = home;
    try {
      const sessionsDir = getSessionsDir();
      await mkdir(sessionsDir, { recursive: true });
      const workspaceRoot = path.join(home, "Project");
      await mkdir(workspaceRoot, { recursive: true });
      const filler = "y".repeat(2_000);
      const messages = Array.from({ length: 40 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        text: filler,
        createdAt: index + 1
      }));
      const writeAll = Array.from({ length: 300 }, (_, index) =>
        writeFile(
          path.join(sessionsDir, `corpus-${index}.json`),
          JSON.stringify({
            schemaVersion: 1,
            data: {
              id: `corpus-${index}`,
              title: `Corpus chat ${index}`,
              workspaceRoot,
              projectName: "Project",
              settings: defaultSettings,
              createdAt: 1,
              updatedAt: index + 1,
              messages
            }
          })
        )
      );
      await Promise.all(writeAll);

      const coldStart = performance.now();
      const cold = listSessions(workspaceRoot);
      const coldMs = performance.now() - coldStart;
      expect(cold).toHaveLength(300);
      expect(coldMs).toBeLessThan(3_000);

      const warmStart = performance.now();
      const warm = listSessions(workspaceRoot);
      const warmMs = performance.now() - warmStart;
      expect(warm).toHaveLength(300);
      // The import pass is one-time; repeat listings are one indexed query —
      // a sidebar refresh stays single-digit milliseconds on a full corpus.
      expect(warmMs).toBeLessThan(50);

      // A rename lands in the row the query returns.
      expect(renameSession("corpus-7", "Renamed from the sidebar")).toBe(true);
      expect(listSessions(workspaceRoot).find((row) => row.id === "corpus-7")?.title).toBe(
        "Renamed from the sidebar"
      );

      // A deleted session leaves the listing with its row.
      expect((await deleteSession("corpus-9")).ok).toBe(true);
      expect(listSessions(workspaceRoot).some((row) => row.id === "corpus-9")).toBe(false);
    } finally {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
    }
  });

  it("imports a session file added after a previous listing", async () => {
    const previousHome = process.env.HOME;
    const home = await makeTempDir("mokun-home-gate-");
    process.env.HOME = home;
    try {
      const sessionsDir = getSessionsDir();
      await mkdir(sessionsDir, { recursive: true });
      const workspaceRoot = path.join(home, "Project");
      const writeSession = (id: string) =>
        writeFile(
          path.join(sessionsDir, `${id}.json`),
          JSON.stringify({
            schemaVersion: 1,
            data: {
              id,
              title: id,
              workspaceRoot,
              projectName: "Project",
              settings: defaultSettings,
              createdAt: 1,
              updatedAt: 1,
              messages: [{ role: "user", text: "hi", createdAt: 1 }]
            }
          })
        );

      await writeSession("first");
      expect(listSessions(workspaceRoot).map((row) => row.id)).toEqual(["first"]);

      // A new entry bumps the directory mtime; the feed must not skip it.
      // The delay keeps the two writes off the same mtime tick.
      await new Promise((resolve) => setTimeout(resolve, 10));
      await writeSession("second");
      expect(
        listSessions(workspaceRoot)
          .map((row) => row.id)
          .sort()
      ).toEqual(["first", "second"]);
    } finally {
      if (previousHome === undefined) delete process.env.HOME;
      else process.env.HOME = previousHome;
    }
  });
});
