import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { handleShellTool } from "../shell-tool-handlers.js";
import { appendShellEffects, parseShellEffects } from "../../../shell/shell-effects.js";
import { getShellManager } from "../../../shell/shell-task-registry.js";

async function start(command: string) {
  const root = makeTempDirSync("mokun-shell-start-");
  const raw = (await handleShellTool("shell_start", root, { command }))!;
  return { root, raw, result: JSON.parse(raw) as Record<string, unknown> };
}

describe.skipIf(process.platform === "win32")("shell_start and its task's end", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  for (const transport of ["pipe", "file"] as const) {
    it(`reports a command that ended at once as ended (${transport})`, async () => {
      if (transport === "file") vi.stubEnv("MOKUN_FORCE_FILE_BACKED_SHELL", "1");
      const { result } = await start("echo boom >&2; exit 3");
      expect(result).toMatchObject({ success: false, status: "failed", exit_code: 3 });
      expect(result.output_tail).toContain("boom");
      expect(result.message).toContain("already ended");
    });

    it(`keeps the effects readable after a long output (${transport})`, async () => {
      if (transport === "file") vi.stubEnv("MOKUN_FORCE_FILE_BACKED_SHELL", "1");
      const { raw } = await start("seq 1 60000");
      const output = appendShellEffects(raw, { touched: ["out/list.txt"], deleted: [] });
      expect(output).not.toContain("[MOKUN_");
      expect(parseShellEffects(output)).toEqual({ touched: ["out/list.txt"], deleted: [] });
    });
  }

  it("answers running for a task that is still running", async () => {
    const { root, result } = await start("sleep 30");
    expect(result).toMatchObject({ success: true, status: "running" });
    getShellManager(root).killAll();
  });
});
