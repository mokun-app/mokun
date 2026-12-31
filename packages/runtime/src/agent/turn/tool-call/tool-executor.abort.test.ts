import { describe, expect, it, vi } from "vitest";

import {
  reportWorkDone,
  runWithHandlerRefusalProbe,
  type HandlerRefusalProbe
} from "../../../utils/tool-call-context.js";
import { runToolWithOptionalAbort } from "./tool-executor.js";

describe("runToolWithOptionalAbort", () => {
  it("returns cancelled when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const run = vi.fn(async () => "ok");
    const result = await runToolWithOptionalAbort(controller.signal, run);
    expect(JSON.parse(result)).toMatchObject({ code: "aborted" });
    expect(run).not.toHaveBeenCalled();
  });

  it("resolves cancelled when abort fires mid-flight", async () => {
    const controller = new AbortController();
    const resultPromise = runToolWithOptionalAbort(
      controller.signal,
      () =>
        new Promise<string>((resolve) => {
          setTimeout(() => resolve("late"), 500);
        })
    );
    controller.abort();
    const result = await resultPromise;
    expect(JSON.parse(result)).toMatchObject({ code: "aborted", success: false });
  });

  it("answers with the finished work when only its checks were stopped", async () => {
    const controller = new AbortController();
    const probe: HandlerRefusalProbe = { refused: false };
    const pending = runWithHandlerRefusalProbe(probe, () =>
      runToolWithOptionalAbort(
        controller.signal,
        async () => {
          reportWorkDone(() => "written");
          return new Promise<string>(() => {});
        },
        probe
      )
    );
    controller.abort();
    expect(await pending).toBe("written");
  });

  it("returns the tool result when not aborted", async () => {
    const result = await runToolWithOptionalAbort(undefined, async () => "done");
    expect(result).toBe("done");
  });
});
