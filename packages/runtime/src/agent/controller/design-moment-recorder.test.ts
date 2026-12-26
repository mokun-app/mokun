import { readFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { ReplayTraceRecorder } from "../trace/trace-recorder.js";
import { DesignMomentRecorder } from "./design-moment-recorder.js";
import { SubmitInputState } from "../orchestrator/host-submit-input-state.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

const MOMENT = { moment: "history_step", variant: "undo", outcome: "ok", durationMs: 40 } as const;

async function eventsOf(file: string): Promise<Array<Record<string, unknown>>> {
  const lines = (await readFile(file, "utf8")).trim().split("\n");
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("DesignMomentRecorder", () => {
  it("records on the running submit's recorder with its id and the serving class", () => {
    const record = vi.fn();
    const orchestrator = { traceRecorder: { record }, submitInput: submitInputOf("submit-7") };
    const recorder = new DesignMomentRecorder(
      { getServingClass: () => "local_fragile" },
      () => ({ getState: () => ({ sessionId: "s", generating: true }) as never }),
      { activeOrchestrator: () => orchestrator as never }
    );
    recorder.record(MOMENT);
    expect(record).toHaveBeenCalledWith({
      type: "design_moment",
      moment: "history_step",
      variant: "undo",
      outcome: "ok",
      durationMs: 40,
      servingClass: "local_fragile",
      submitId: "submit-7"
    });
  });

  it("leaves the stale submit id off between submits", () => {
    const record = vi.fn();
    const orchestrator = { traceRecorder: { record }, submitInput: submitInputOf("old-submit") };
    new DesignMomentRecorder(
      {},
      () => ({ getState: () => ({ sessionId: "s", generating: false }) as never }),
      { activeOrchestrator: () => orchestrator as never }
    ).record(MOMENT);
    expect(record.mock.calls[0]![0]).not.toHaveProperty("submitId");
    expect(record.mock.calls[0]![0]).not.toHaveProperty("servingClass");
  });

  it("makes one recorder per conversation through the trace factory when no submit built one", async () => {
    const dir = await makeTempDir("design-moment-recorder-");
    const file = path.join(dir, "trace.jsonl");
    const factory = vi.fn((sessionId: string) => new ReplayTraceRecorder(file, { sessionId }));
    const recorder = new DesignMomentRecorder(
      { traceRecorderFactory: factory, getServingClass: () => "hosted" },
      () => ({ getState: () => ({ sessionId: "s", generating: false }) as never }),
      { activeOrchestrator: () => null }
    );
    recorder.record(MOMENT);
    recorder.record({ ...MOMENT, variant: "redo" });
    expect(factory).toHaveBeenCalledTimes(1);
    await factory.mock.results[0]!.value.flush();
    const rows = await eventsOf(file);
    expect(rows.map((row) => row.type)).toEqual(["trace_header", "design_moment", "design_moment"]);
    expect(rows[2]).toMatchObject({ variant: "redo", servingClass: "hosted" });
  });

  it("never throws into the caller", () => {
    const recorder = new DesignMomentRecorder(
      {},
      () => ({ getState: () => ({ sessionId: "s", generating: false }) as never }),
      {
        activeOrchestrator: () => {
          throw new Error("gone");
        }
      }
    );
    expect(() => recorder.record(MOMENT)).not.toThrow();
  });
});
