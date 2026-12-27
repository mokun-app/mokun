import { describe, expect, it } from "vitest";
import {
  liveFailureNotice,
  readProviderRemedy,
  systemFailureNotice,
  systemFailureRemedy
} from "./failure-notice.js";

/** Rows as the runtime writes them (`agent/presentation/failure-view.test.ts`). */
const runFailed = {
  role: "system",
  text: "Error: Too many requests: Wait.",
  noticeKind: "run_failed",
  noticeArgs: {
    errorKind: "rate_limited",
    detail: "Too many requests: Wait.",
    title: "Too many requests",
    summary: "Wait.",
    icon: "alert"
  }
};

const promptFailed = {
  role: "system",
  text: "MCP prompt /tide failed: no folder",
  noticeKind: "mcp_prompt_failed",
  noticeArgs: { command: "tide", error: "no folder", title: "Response failed", icon: "alert" }
};

describe("systemFailureNotice", () => {
  it("shows the runtime's title, summary and icon as they are", () => {
    expect(systemFailureNotice(runFailed)).toEqual({
      title: "Too many requests",
      detail: "Wait.",
      icon: "alert"
    });
    expect(
      systemFailureNotice({ ...runFailed, noticeArgs: { title: "Model", icon: "unloaded" } })
    ).toEqual({ title: "Model", detail: null, icon: "unloaded" });
    expect(systemFailureNotice(promptFailed)?.detail).toBeNull();
  });

  it("leaves a row without a title, info rows and other roles alone", () => {
    const untitled = { ...runFailed, noticeArgs: { errorKind: "rate_limited" } };
    expect(systemFailureNotice(untitled)).toBeNull();
    expect(systemFailureNotice({ ...runFailed, noticeKind: "context_compacted" })).toBeNull();
    expect(systemFailureNotice({ ...runFailed, role: "assistant" })).toBeNull();
  });
});

describe("liveFailureNotice", () => {
  it("takes the newest failure row after the last user message", () => {
    const user = { role: "user" };
    expect(liveFailureNotice([user, runFailed, promptFailed])?.title).toBe("Response failed");
    expect(liveFailureNotice([user, runFailed, { role: "assistant" }])?.title).toBe(
      "Too many requests"
    );
    expect(liveFailureNotice([runFailed, user])).toBeNull();
  });
});

describe("provider remedy", () => {
  it("reads only the two values the client can act on", () => {
    expect(readProviderRemedy("open_providers")).toBe("open_providers");
    expect(readProviderRemedy("pick_model")).toBe("pick_model");
    expect(readProviderRemedy("open_context_settings")).toBeNull();
    expect(readProviderRemedy(undefined)).toBeNull();
  });

  it("belongs to failure notices only", () => {
    const args = { errorKind: "auth_missing", remedy: "open_providers" };
    expect(
      systemFailureRemedy({ role: "system", noticeKind: "run_failed", noticeArgs: args })
    ).toBe("open_providers");
    expect(
      systemFailureRemedy({ role: "system", noticeKind: "info", noticeArgs: args })
    ).toBeNull();
    expect(
      systemFailureRemedy({ role: "assistant", noticeKind: "run_failed", noticeArgs: args })
    ).toBeNull();
  });
});
