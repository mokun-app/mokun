import { describe, expect, it } from "vitest";

import { PromptStabilityMonitor } from "./prompt-stability.js";

describe("PromptStabilityMonitor (L11)", () => {
  it("reports drift when a stable layer changes bytes within one submit", () => {
    const monitor = new PromptStabilityMonitor();
    expect(monitor.observe("constitution", "system prompt v1")).toBeNull();
    expect(monitor.observe("constitution", "system prompt v1")).toBeNull();
    const drift = monitor.observe("constitution", "system prompt v2");
    expect(drift?.layer).toBe("constitution");
    expect(drift?.previousHash).not.toBe(drift?.currentHash);
  });

  it("re-baselines silently on a sanctioned generation bump", () => {
    const monitor = new PromptStabilityMonitor();
    expect(monitor.observe("tool_schemas", "[specs v1]", 1)).toBeNull();
    // enable_tool_group bumped the freeze version — new bytes are sanctioned.
    expect(monitor.observe("tool_schemas", "[specs v2]", 2)).toBeNull();
    // …but unsanctioned churn within the new generation still reports.
    expect(monitor.observe("tool_schemas", "[specs v2 mutated]", 2)).not.toBeNull();
  });

  it("resets across submits", () => {
    const monitor = new PromptStabilityMonitor();
    expect(monitor.observe("constitution", "a")).toBeNull();
    monitor.beginSubmit();
    expect(monitor.observe("constitution", "b")).toBeNull();
  });

  it("tracks project and memory layers independently (L11)", () => {
    const monitor = new PromptStabilityMonitor();
    expect(monitor.observe("project", "workplan v1")).toBeNull();
    expect(monitor.observe("memory", "memories v1")).toBeNull();
    expect(monitor.observe("project", "workplan v1")).toBeNull();
    expect(monitor.observe("memory", "memories v2")?.layer).toBe("memory");
    expect(monitor.observe("project", "workplan v2")?.layer).toBe("project");
  });

  it("observes template_kwargs as a prompt layer", () => {
    const monitor = new PromptStabilityMonitor();
    expect(monitor.observe("template_kwargs", '{"preserve_thinking":true}')).toBeNull();
    expect(monitor.observe("template_kwargs", '{"enable_thinking":false}')?.layer).toBe(
      "template_kwargs"
    );
  });
});
