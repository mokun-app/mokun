import { describe, expect, it } from "vitest";

import { SubmitCounterState } from "./host-submit-counters-state.js";
import { recordProvenanceNearMiss, type SpineFacadeHost } from "./orchestrator-spine-facade.js";
import { SubmitInputState } from "./host-submit-input-state.js";
import { hostStub } from "./host-stub-test-support.js";

function submitInputOf(traceSubmitId: string): SubmitInputState {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace(traceSubmitId, undefined);
  return submitInput;
}

function stubHost() {
  const records: Array<Record<string, unknown>> = [];
  const host = hostStub<SpineFacadeHost>({
    submitCounters: new SubmitCounterState(),
    submitInput: submitInputOf("submit-1"),
    traceRecorder: { record: (entry: Record<string, unknown>) => records.push(entry) }
  });
  return { host, records };
}

describe("recordProvenanceNearMiss", () => {
  it("labels the recorded value as a score, whichever signal produced it", () => {
    const { host, records } = stubHost();
    recordProvenanceNearMiss(host, "workspace_create", 0.8, "untrusted_origin");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ decision: "warn", reason: "score=0.800" });
  });

  it("records at most eight near misses per submit", () => {
    const { host, records } = stubHost();
    for (let i = 0; i < 12; i += 1) {
      recordProvenanceNearMiss(host, "shell_exec", 0.4, "untrusted_origin");
    }
    expect(records).toHaveLength(8);
  });
});
