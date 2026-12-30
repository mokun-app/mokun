import { describe, expect, it, vi } from "vitest";

import { runShell } from "./shell.js";
import { testHost, testPrompt } from "./test-support/host.js";
import type { ReaderPanel } from "./ui/reader.js";

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(process.platform === "win32")("a command of the person's own", () => {
  it("gives what it printed to the message with enter, once it is over", async () => {
    const host = testHost();
    host.app.prompt = testPrompt(host.app);
    runShell(host.app, "echo north quay");
    const box = () => host.boxes.at(-1) as unknown as ReaderPanel;
    await vi.waitFor(() => expect(box().render(80).join("\n")).toContain("enter add to message"));
    box().handleInput("\r");
    expect(host.boxes).toEqual([]);
    expect(host.app.prompt.getExpandedText()).toContain("north quay");
  });

  it("leaves what is typed to the message, and the output out of it", async () => {
    const host = testHost();
    host.app.prompt = testPrompt(host.app);
    runShell(host.app, "echo north quay");
    const box = () => host.boxes.at(-1) as unknown as ReaderPanel;
    await vi.waitFor(() => expect(box().render(80).join("\n")).toContain("enter add to message"));
    box().handleInput("q");
    expect(host.boxes).toEqual([]);
    expect(host.app.prompt.getExpandedText()).toBe("q");
    host.app.prompt.setText("");
    expect(host.boxes).toEqual([]);
  });

  it("goes on while the person types, and shows its box again after that", async () => {
    const host = testHost();
    host.app.prompt = testPrompt(host.app);
    runShell(host.app, "echo child=$$; exec sleep 60");
    const box = () => host.boxes.at(-1) as unknown as ReaderPanel;
    const text = () => box().render(80).join("\n");
    await vi.waitFor(() => expect(text()).toMatch(/child=\d+/));
    const child = Number(/child=(\d+)/.exec(text())![1]);
    box().handleInput("w");
    expect(host.boxes).toEqual([]);
    expect(host.app.prompt.getExpandedText()).toBe("w");
    expect(alive(child)).toBe(true);
    host.app.prompt.setText("");
    expect(text()).toContain(`child=${child}`);
    host.app.dismissTop();
    await vi.waitFor(() => expect(alive(child)).toBe(false), { timeout: 5_000 });
  });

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
