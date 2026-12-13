import { describe, expect, it } from "vitest";
import { describeFetchError } from "./openai-error-mapping.js";

describe("describeFetchError for an unreachable endpoint", () => {
  it("names the host and port, never the path or query of the base URL", () => {
    const failure = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })
    });
    const described = describeFetchError(failure, {
      baseUrl: "https://gateway.example.test:8443/v1/sk-demo-token-123?key=demo-secret",
      timeoutMs: 1000
    }) as Error;
    expect(described.message).toContain("gateway.example.test:8443");
    expect(described.message).toContain("ECONNREFUSED");
    expect(described.message).not.toContain("sk-demo-token-123");
    expect(described.message).not.toContain("demo-secret");
  });
});
