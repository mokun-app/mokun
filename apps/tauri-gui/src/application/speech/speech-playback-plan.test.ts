import { describe, expect, it } from "vitest";
import {
  START_BUFFER_SECONDS,
  createChunkLedger,
  shouldStartPlayback
} from "./speech-playback-plan.js";

describe("shouldStartPlayback", () => {
  it("waits for a few frames unless the chunk is complete", () => {
    expect(shouldStartPlayback(START_BUFFER_SECONDS - 0.01, false)).toBe(false);
    expect(shouldStartPlayback(START_BUFFER_SECONDS, false)).toBe(true);
    expect(shouldStartPlayback(0.02, true)).toBe(true);
  });
});

describe("createChunkLedger", () => {
  it("completes a chunk when its last buffer finished and its closing frame arrived", () => {
    const ledger = createChunkLedger();
    ledger.scheduled("1.0.0");
    ledger.scheduled("1.0.0");
    expect(ledger.finished("1.0.0")).toBe(false);
    expect(ledger.closed("1.0.0")).toBe(false);
    expect(ledger.finished("1.0.0")).toBe(true);
  });

  it("completes at the closing frame when everything already played", () => {
    const ledger = createChunkLedger();
    ledger.scheduled("c");
    expect(ledger.finished("c")).toBe(false);
    expect(ledger.closed("c")).toBe(true);
  });

  it("completes a chunk without audio at its closing frame", () => {
    const ledger = createChunkLedger();
    expect(ledger.closed("quiet")).toBe(true);
    expect(ledger.closed("quiet")).toBe(true);
  });

  it("never completes a discarded chunk and forgets everything on reset", () => {
    const ledger = createChunkLedger();
    ledger.scheduled("a");
    ledger.discard("a");
    // A late buffer of a dropped chunk counts as a fresh, unclosed chunk.
    expect(ledger.finished("a")).toBe(false);
    ledger.scheduled("b");
    ledger.reset();
    expect(ledger.closed("b")).toBe(true);
  });
});
