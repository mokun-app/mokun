import { failedNotice } from "./generation-status.js";
import { describe, expect, it } from "vitest";
import {
  failureNoticePresentation,
  readProviderRemedy,
  systemFailureNotice,
  systemFailureRemedy
} from "./failure-notice.js";

describe("failureNoticePresentation", () => {
  it("takes the runtime's Title: detail split as is", () => {
    expect(failureNoticePresentation("Error: Connection lost: the stream ended.", null)).toEqual({
      title: "Connection lost",
      detail: "the stream ended"
    });
  });

  it("splits on the full-width colon of Chinese and Japanese", () => {
    expect(failureNoticePresentation("额度已用完：请充值", null)).toEqual({
      title: "额度已用完",
      detail: "请充值"
    });
  });

  it("uses the class copy of the failure kind when the notice does not split", () => {
    expect(failureNoticePresentation("HTTP 402", "quota_exhausted")).toMatchObject({
      title: "Out of credits"
    });
    expect(failureNoticePresentation("whatever", "model_unloaded").title).toBe("Model unloaded");
    expect(failureNoticePresentation("whatever", "rate_limited").title).toBe("Rate limited");
  });

  it("falls back to a generic title with the concise detail for an unknown kind", () => {
    expect(
      failureNoticePresentation(
        'HTTP 500 {"error":{"message":"upstream down"}} Request: m=x',
        "unknown"
      )
    ).toEqual({ title: "Generation failed", detail: "upstream down" });
  });

  it("does not split a URL or a JSON dump into a title", () => {
    expect(failureNoticePresentation("see https://x.test: boom", null).title).toBe(
      "Generation failed"
    );
  });
});

describe("systemFailureNotice", () => {
  it("reads the error kind from the notice args of a failure row", () => {
    expect(
      systemFailureNotice({
        role: "system",
        text: "unreadable",
        noticeKind: "run_failed",
        noticeArgs: { errorKind: "rate_limited" }
      })?.title
    ).toBe("Rate limited");
  });

  it("leaves info rows and other roles alone", () => {
    expect(
      systemFailureNotice({ role: "system", text: "x", noticeKind: "context_compacted" })
    ).toBe(null);
    expect(systemFailureNotice({ role: "assistant", text: "x", noticeKind: "run_failed" })).toBe(
      null
    );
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

describe("a notice that names a remedy", () => {
  const detail = `${"The model is loaded with too small a context. ".repeat(4)}Choose another model.`;
  const message = {
    role: "system",
    text: `Model context too small: ${detail}`,
    noticeKind: "run_failed"
  };

  it("keeps the runtime's detail whole, where provider text is shortened", () => {
    // Cleaned like the Mac's conciseSystemDetail (edge periods go), but never cut.
    expect(systemFailureNotice({ ...message, noticeArgs: { remedy: "pick_model" } })?.detail).toBe(
      detail.slice(0, -1)
    );
    expect(systemFailureNotice({ ...message, noticeArgs: {} })?.detail?.endsWith("...")).toBe(true);
  });
});

describe("failure bar detail", () => {
  it("is cleaned of request dumps but never cut", () => {
    const long = `${"Reload the model with a larger context, ".repeat(6)}then continue.`;
    expect(long.length).toBeGreaterThan(150);
    const text = `Model context too small: ${long} Request: POST /v1/chat`;
    expect(failedNotice({ message: text }).detail).toBe(long.slice(0, -1));
  });
});
