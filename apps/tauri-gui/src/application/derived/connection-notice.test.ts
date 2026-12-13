import { describe, expect, it } from "vitest";
import type { StoreConnectionStatus } from "../chat-store-view.js";
import { connectionLabel, connectionNotice, isPendingConnection } from "./connection-notice.js";

const GRACE = 10_000;

describe("connectionLabel", () => {
  it("maps every connection state to one short label", () => {
    expect(connectionLabel("ready")).toBe("Connected");
    expect(connectionLabel("idle")).toBe("Connecting…");
    expect(connectionLabel("connecting")).toBe("Connecting…");
    expect(connectionLabel("reconnecting")).toBe("Reconnecting…");
    expect(connectionLabel("failed")).toBe("Can't reach the runtime");
    expect(connectionLabel("incompatible")).toBe("Runtime version doesn't match");
    expect(connectionLabel("stopped")).toBe("Runtime stopped");
    expect(connectionLabel(undefined)).toBe("Not connected");
  });
});

describe("connectionNotice", () => {
  it("shows nothing while connected", () => {
    expect(connectionNotice("ready", 0, GRACE)).toBeNull();
    expect(connectionNotice("ready", GRACE * 3, GRACE)).toBeNull();
  });

  it("stays calm while a connect is pending within the grace period", () => {
    for (const status of ["idle", "connecting", "reconnecting"] as const) {
      expect(isPendingConnection(status)).toBe(true);
      expect(connectionNotice(status, 0, GRACE)).toBeNull();
      expect(connectionNotice(status, GRACE - 1, GRACE)).toBeNull();
    }
  });

  it("reports a connect still pending after the grace period", () => {
    for (const status of ["idle", "connecting", "reconnecting"] as const) {
      const notice = connectionNotice(status, GRACE, GRACE);
      expect(notice?.kind).toBe("slow");
      expect(notice?.role).toBe("status");
      expect(notice?.title).toBe("Still connecting to the runtime");
    }
  });

  it("names the project whose runtime is being opened at once, then reports a slow start", () => {
    for (const status of ["idle", "connecting"] as const) {
      const notice = connectionNotice(status, 0, GRACE, "billing-api");
      expect(notice?.kind).toBe("opening");
      expect(notice?.role).toBe("status");
      expect(notice?.title).toBe("Opening billing-api…");
      expect(notice?.detail).toBe("");
      expect(connectionNotice(status, GRACE, GRACE, "billing-api")?.kind).toBe("slow");
    }
    expect(connectionNotice("reconnecting", 0, GRACE, "billing-api")).toBeNull();
    expect(connectionNotice("ready", 0, GRACE, "billing-api")).toBeNull();
    expect(connectionNotice("failed", 0, GRACE, "billing-api")?.kind).toBe("failed");
  });

  it("reports settled failures at once, whatever the elapsed time", () => {
    const cases: Array<[StoreConnectionStatus, string, "alert" | "status"]> = [
      ["failed", "Can't reach the runtime", "alert"],
      ["incompatible", "Runtime version doesn't match", "alert"],
      ["stopped", "Runtime stopped", "status"]
    ];
    for (const [status, title, role] of cases) {
      expect(isPendingConnection(status)).toBe(false);
      const notice = connectionNotice(status, 0, GRACE);
      expect(notice?.kind).toBe(status);
      expect(notice?.title).toBe(title);
      expect(notice?.title).toBe(connectionLabel(status));
      expect(notice?.role).toBe(role);
    }
  });

  it("names the version mismatch and the way out", () => {
    const detail = connectionNotice("incompatible", 0, GRACE)?.detail ?? "";
    expect(detail).toContain("same version");
  });

  it("defaults the grace period to the runtime client's bound", () => {
    expect(connectionNotice("connecting", 9_999)).toBeNull();
    expect(connectionNotice("connecting", 10_000)?.kind).toBe("slow");
  });
});
