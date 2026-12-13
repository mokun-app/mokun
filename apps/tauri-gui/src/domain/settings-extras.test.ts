import { describe, expect, it } from "vitest";
import {
  docSyncIsBusy,
  docSyncPagesFor,
  readDocSyncStatus,
  readLspServers,
  readOsSandboxStatus
} from "./settings-extras.js";

describe("settings-extras readers", () => {
  it("reads LSP servers and drops malformed rows", () => {
    const servers = readLspServers({
      servers: [
        {
          id: "typescript",
          label: "TypeScript",
          fileTypes: [".ts", ".tsx", 7],
          installed: true,
          source: "project",
          relevantForWorkspace: true,
          linterOnly: false,
          installMethod: "npm",
          docsUrl: "https://example.com"
        },
        { id: "", label: "broken" },
        "nope"
      ]
    });
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({
      id: "typescript",
      fileTypes: [".ts", ".tsx"],
      installed: true,
      source: "project"
    });
  });

  it("reads DocSync status, drops malformed libraries and matches synced pages by tech", () => {
    const status = readDocSyncStatus({
      enabled: true,
      state: "syncing",
      detected: [{ tech: "react", version: "19.1.0" }, { version: "1" }, "bogus"],
      synced: [{ tech: "react", version: "19.1.0", pages: 12 }],
      errorMessage: ""
    });
    expect(status).toEqual({
      enabled: true,
      state: "syncing",
      detected: [{ tech: "react", version: "19.1.0" }],
      synced: [{ tech: "react", version: "19.1.0", pages: 12 }],
      errorMessage: null
    });
    expect(status && docSyncIsBusy(status)).toBe(true);
    expect(status && docSyncPagesFor({ tech: "react", version: "" }, status)).toBe(12);
    expect(readDocSyncStatus({ state: "exploded" })?.state).toBe("idle");
    expect(readDocSyncStatus(null)).toBeNull();
  });

  it("reads OS sandbox readiness and rejects payloads without a measured verdict", () => {
    expect(
      readOsSandboxStatus({
        platform: "win32",
        helper: "srt-win",
        helperPath: "C:/app/srt-win.exe",
        mode: "require",
        required: true,
        ready: false,
        reason: "not provisioned",
        canSetUp: true,
        checkedAt: 1
      })
    ).toEqual({
      platform: "win32",
      helper: "srt-win",
      mode: "require",
      required: true,
      ready: false,
      reason: "not provisioned",
      remediation: null,
      canSetUp: true,
      loopbackClosed: false
    });
    expect(readOsSandboxStatus({ platform: "linux" })).toBeNull();
    expect(readOsSandboxStatus({ ready: true, helper: "docker", mode: "weird" })).toMatchObject({
      helper: null,
      mode: "prefer"
    });
  });
});
