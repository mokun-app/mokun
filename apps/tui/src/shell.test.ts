import { describe, expect, it, vi } from "vitest";

import { runShell } from "./shell.js";
import { testHost } from "./test-support/host.js";

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(process.platform === "win32")("a command of the person's own", () => {
  it("ends with everything it started when its box is closed, and says so", async () => {
    const host = testHost();
    runShell(host.app, "sleep 60 & echo child=$!; wait; echo later");
    const box = () => host.boxes.at(-1) as unknown as { render(width: number): string[] };
    const text = () => box().render(80).join("\n");
    await vi.waitFor(() => expect(text()).toMatch(/child=\d+/));
    expect(text()).toContain("esc stop");
    const child = Number(/child=(\d+)/.exec(text())![1]);
    expect(alive(child)).toBe(true);
    host.app.dismissTop();
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 5_000 });
  });
});
