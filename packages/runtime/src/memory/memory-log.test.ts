import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { MemoryService } from "./memory-service.js";

describe("memory log", () => {
  afterEach(() => vi.restoreAllMocks());

  it("never writes a user query or a memory topic into the log", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const svc = new MemoryService({
      dbPath: join(makeTempDirSync("mokun-memory-log-"), "mem.db")
    });

    svc.noteRetrieval(0, "Wie lautet das Passwort des Wartungsportals für Familie Beispiel?");
    svc.create({
      workspaceHash: "log-ws",
      sessionId: "s",
      category: "preference",
      topic: "Urlaubsplanung der Familie Beispiel",
      content: "Fährt im August an die Ostsee.",
      source: "user"
    });
    svc.create({
      workspaceHash: "log-ws",
      sessionId: "s",
      category: "preference",
      topic: "Urlaubsplanung der Familie Beispiel",
      content: "Fährt im September in die Berge.",
      source: "user"
    });

    const log = lines.join("\n");
    expect(log).toContain("retrieval-empty");
    expect(log).toContain("[memory] write");
    expect(log).not.toMatch(/Passwort|Wartungsportal|Familie|Urlaubsplanung/);
  });

  it("keeps two different queries apart by a stable reference", () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const svc = new MemoryService({
      dbPath: join(makeTempDirSync("mokun-memory-log-"), "mem.db")
    });
    svc.noteRetrieval(0, "erste Anfrage");
    svc.noteRetrieval(0, "erste Anfrage");
    svc.noteRetrieval(0, "zweite Anfrage");
    expect(lines[0]).toBe(lines[1]);
    expect(lines[0]).not.toBe(lines[2]);
  });
});
