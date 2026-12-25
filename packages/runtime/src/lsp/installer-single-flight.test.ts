import { afterEach, describe, expect, it, vi } from "vitest";

const npmRuns: Array<() => void> = [];

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const execFile = ((...args: unknown[]) => {
    const callback = args[args.length - 1] as (error: null, out: object) => void;
    npmRuns.push(() => callback(null, { stdout: "", stderr: "" }));
  }) as unknown as typeof actual.execFile;
  return { ...actual, execFile };
});

vi.mock("../diagnostics/lsp-managed-dir.js", async () => {
  const { makeTempDirSync } = await import("@mokun/core/test-support");
  const dir = makeTempDirSync("mokun-lsp-install-");
  return { getManagedLspDir: () => dir, getManagedLspBinDir: () => dir };
});

describe("installLspServer single flight", () => {
  afterEach(() => {
    npmRuns.length = 0;
  });

  it("runs one npm install for concurrent calls and lets a later call start its own", async () => {
    const { installLspServer } = await import("./installer.js");
    const first = installLspServer("typescript", "/tmp/ws-a");
    const second = installLspServer("typescript", "/tmp/ws-b");
    await vi.waitFor(() => expect(npmRuns.length).toBe(1));
    npmRuns[0]!();
    const [a, b] = await Promise.all([first, second]);
    expect(a.success).toBe(true);
    expect(b.success).toBe(true);
    expect(npmRuns.length).toBe(1);

    const third = installLspServer("typescript", "/tmp/ws-a");
    await vi.waitFor(() => expect(npmRuns.length).toBe(2));
    npmRuns[1]!();
    await third;
  });
});
