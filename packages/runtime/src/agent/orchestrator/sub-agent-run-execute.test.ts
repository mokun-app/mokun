// A run that fails before it holds a slot must still end: its roster row would say running forever.
import { describe, expect, it, vi } from "vitest";

import { executeSubAgentRun, type SubAgentRunHost } from "./sub-agent-run-execute.js";
import type { SubAgentEntry } from "./sub-agent-run-lifecycle.js";

describe("executeSubAgentRun", () => {
  it("answers with a failed result when the endpoint lookup throws", async () => {
    const host = {
      lanes: new Map(),
      gateway: {
        getEndpointUrl: () => {
          throw new Error("no endpoint");
        }
      }
    } as unknown as SubAgentRunHost;
    const entry = {
      session: { state: { id: "sa-1", name: "Flat White", type: "explore" } }
    } as unknown as SubAgentEntry;
    const detach = vi.fn();

    const { result } = await executeSubAgentRun(
      host,
      entry,
      new AbortController().signal,
      () => {},
      detach
    );

    expect(result.stoppedBy).toBe("error");
    expect(result.output).toContain("no endpoint");
    expect(detach).toHaveBeenCalledTimes(1);
  });
});
