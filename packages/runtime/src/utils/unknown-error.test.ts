import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeNetworkError,
  isMissingPathError,
  noteSuppressedError,
  toError,
  unknownErrorCode,
  unknownErrorMessage,
  unknownErrorStderr
} from "./unknown-error.js";

describe("unknown-error helpers", () => {
  it("reads Error.message", () => {
    expect(unknownErrorMessage(new Error("boom"))).toBe("boom");
  });

  it("falls back for empty values", () => {
    expect(unknownErrorMessage(null, "fallback")).toBe("fallback");
  });

  it("reads Node error codes and stderr buffers", () => {
    expect(unknownErrorCode({ code: "ENOENT" })).toBe("ENOENT");
    expect(unknownErrorStderr({ stderr: Buffer.from("oops") })).toBe("oops");
  });
});

describe("noteSuppressedError", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("reports a best-effort failure once per site and error kind", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const enoent = Object.assign(new Error("no such file"), { code: "ENOENT" });
    noteSuppressedError("test.bestEffortOnce", enoent);
    noteSuppressedError("test.bestEffortOnce", enoent);
    noteSuppressedError(
      "test.bestEffortOnce",
      Object.assign(new Error("denied"), { code: "EACCES" })
    );
    expect(warn.mock.calls.map((call) => call[0])).toEqual([
      "[suppressed] test.bestEffortOnce (best-effort): no such file",
      "[suppressed] test.bestEffortOnce (best-effort): denied"
    ]);
  });

  it("keeps probes quiet unless MOKUN_DEBUG_SUPPRESSED=1", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    noteSuppressedError("test.probeQuiet", new SyntaxError("Unexpected token"), "probe");
    expect(warn).not.toHaveBeenCalled();
    vi.stubEnv("MOKUN_DEBUG_SUPPRESSED", "1");
    noteSuppressedError("test.probeDebug", new SyntaxError("Unexpected token"), "probe");
    expect(warn).toHaveBeenCalledWith("[suppressed] test.probeDebug (probe): Unexpected token");
  });

  it("never throws, even when the error or the log sink does", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {
      throw new Error("EPIPE");
    });
    const hostile = Object.defineProperty(new Error(), "message", {
      get() {
        throw new Error("getter");
      }
    });
    expect(() => noteSuppressedError("test.hostile", hostile)).not.toThrow();
    expect(() => noteSuppressedError("test.sinkThrows", new Error("x"))).not.toThrow();
  });
});

describe("describeNetworkError", () => {
  const undici = (code: string) =>
    Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error(`connect ${code} 203.0.113.9:443`), { code })
    });

  it("names the cause undici keeps on .cause", () => {
    expect(describeNetworkError(undici("ENOTFOUND"))).toBe(
      "host not found, check the domain name [ENOTFOUND]"
    );
    expect(describeNetworkError(undici("ECONNREFUSED"))).toContain("connection refused");
    expect(describeNetworkError(undici("UND_ERR_CONNECT_TIMEOUT"))).toContain("timed out");
    expect(describeNetworkError(undici("CERT_HAS_EXPIRED"))).toContain("TLS certificate");
  });

  it("keeps a message that already says what happened", () => {
    expect(describeNetworkError(new Error("Too many redirects (more than 5)."))).toBe(
      "Too many redirects (more than 5)."
    );
  });

  it("falls back to the cause text for an unknown code", () => {
    const error = Object.assign(new TypeError("fetch failed"), { cause: new Error("odd socket") });
    expect(describeNetworkError(error)).toBe("fetch failed: odd socket");
  });
});

describe("unknown-error helpers on values that are not Errors", () => {
  it("uses a value's own text and falls back when it has none worth showing", () => {
    expect(unknownErrorMessage("disk full", "fallback")).toBe("disk full");
    expect(unknownErrorMessage(404, "fallback")).toBe("404");
    expect(unknownErrorMessage("", "fallback")).toBe("fallback");
    expect(unknownErrorMessage("   ", "fallback")).toBe("fallback");
    expect(unknownErrorMessage({ toString: () => " \n" }, "fallback")).toBe("fallback");
    expect(unknownErrorMessage({ status: 1 }, "fallback")).toBe("fallback");
    expect(unknownErrorMessage(undefined)).toBe("Unknown error");
    // No toString at all: reading it throws, which must not escape a catch clause.
    expect(unknownErrorMessage(Object.create(null), "fallback")).toBe("fallback");
  });

  it("keeps an Error as it is and wraps anything else with its text", () => {
    const original = new RangeError("out of range");
    expect(toError(original)).toBe(original);
    const wrapped = toError("worker exited");
    expect(wrapped).toBeInstanceOf(Error);
    expect(wrapped.message).toBe("worker exited");
  });

  it("ignores a code that is not a string and a stderr that is not text", () => {
    expect(unknownErrorCode({ code: 1 })).toBeUndefined();
    expect(unknownErrorCode("ENOENT")).toBeUndefined();
    expect(unknownErrorStderr({ stderr: "fatal: no repo" })).toBe("fatal: no repo");
    expect(unknownErrorStderr({ stderr: 2 })).toBe("");
    expect(unknownErrorStderr(null)).toBe("");
  });

  it("counts only an absent path as missing, never a refused one", () => {
    expect(isMissingPathError({ code: "ENOENT" })).toBe(true);
    expect(isMissingPathError({ code: "ENOTDIR" })).toBe(true);
    expect(isMissingPathError({ code: "EACCES" })).toBe(false);
    expect(isMissingPathError(new Error("ENOENT"))).toBe(false);
  });

  it("files a suppressed non-Error under its type", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    noteSuppressedError("test.nonError", "first");
    noteSuppressedError("test.nonError", "second");
    expect(warn.mock.calls).toEqual([["[suppressed] test.nonError (best-effort): first"]]);
    warn.mockRestore();
  });
});

describe("describeNetworkError with a message of its own", () => {
  const coded = (message: string, code: string) => Object.assign(new Error(message), { code });

  it("adds the plain cause once to a message that says more than `fetch failed`", () => {
    expect(describeNetworkError(coded("upload aborted", "EPIPE"))).toBe(
      "upload aborted (connection reset by the server)"
    );
    const already = "connect failed [ECONNREFUSED]";
    expect(describeNetworkError(coded(already, "ECONNREFUSED"))).toBe(already);
  });

  it("appends a code it cannot name, unless the message already carries it", () => {
    const cause = coded("odd socket", "EODD");
    const wrapped = Object.assign(new TypeError("fetch failed"), { cause });
    expect(describeNetworkError(wrapped)).toBe("fetch failed: odd socket [EODD]");
    expect(describeNetworkError(coded("request failed", "EODD"))).toBe("request failed [EODD]");
    expect(describeNetworkError(coded("EODD while reading", "EODD"))).toBe("EODD while reading");
  });
});
