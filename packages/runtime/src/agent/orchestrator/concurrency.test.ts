import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_CONCURRENT_SUBAGENTS,
  MAX_CONCURRENT_SUBAGENTS,
  resolveSubAgentConcurrency
} from "./concurrency.js";

describe("resolveSubAgentConcurrency", () => {
  const previous = process.env.MOKUN_MAX_PARALLEL_SUBAGENTS;

  afterEach(() => {
    if (previous === undefined) {
      delete process.env.MOKUN_MAX_PARALLEL_SUBAGENTS;
    } else {
      process.env.MOKUN_MAX_PARALLEL_SUBAGENTS = previous;
    }
  });

  it("defaults to 2 when unset", () => {
    delete process.env.MOKUN_MAX_PARALLEL_SUBAGENTS;
    expect(resolveSubAgentConcurrency()).toBe(DEFAULT_CONCURRENT_SUBAGENTS);
  });

  it("honors an explicit setting above the old hard cap of 5", () => {
    delete process.env.MOKUN_MAX_PARALLEL_SUBAGENTS;
    expect(resolveSubAgentConcurrency(8)).toBe(8);
  });

  it("clamps to the settings soft ceiling", () => {
    delete process.env.MOKUN_MAX_PARALLEL_SUBAGENTS;
    expect(resolveSubAgentConcurrency(100)).toBe(MAX_CONCURRENT_SUBAGENTS);
    expect(resolveSubAgentConcurrency(0)).toBe(1);
  });

  it("reads MOKUN_MAX_PARALLEL_SUBAGENTS when no setting is passed", () => {
    process.env.MOKUN_MAX_PARALLEL_SUBAGENTS = "4";
    expect(resolveSubAgentConcurrency()).toBe(4);
  });
});
