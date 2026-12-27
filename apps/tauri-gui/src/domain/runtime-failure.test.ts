import { describe, expect, it } from "vitest";

import { connectionNotice } from "../application/derived/connection-notice.js";
import { runtimeFailureCode } from "./runtime-failure.js";

describe("runtime failure codes", () => {
  it("are read from the prefix alone", () => {
    expect(runtimeFailureCode("runtime_protocol_mismatch: speaks 2")).toBe("protocol_mismatch");
    expect(runtimeFailureCode("runtime_sandbox_floor: pid 3")).toBe("sandbox_floor");
    expect(runtimeFailureCode("runtime_unreachable: gone")).toBe("unreachable");
    expect(runtimeFailureCode("failed: runtime_unreachable: gone")).toBeNull();
    expect(runtimeFailureCode("the runtime is unreachable")).toBeNull();
  });

  it("each word their own next step; an unknown failure keeps the general text", () => {
    const detail = (failure: Parameters<typeof connectionNotice>[4]) =>
      connectionNotice("failed", 0, 1_000, undefined, failure)?.detail;
    const general = detail(null);
    expect(general).toContain("restart Mokun");
    expect(detail("sandbox_floor")).toContain("command sandbox");
    expect(detail("unreachable")).toContain("does not answer");
    expect(detail("protocol_mismatch")).toContain("different version");
  });
});
