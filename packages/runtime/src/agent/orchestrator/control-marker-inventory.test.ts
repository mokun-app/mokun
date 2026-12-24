import { describe, expect, it } from "vitest";

import { MARKER_SIGNAL_KINDS, resolveControlSignal } from "./control-arbitration.js";
import { HARNESS_NOTICE_HEADS, NOTICE_HEAD_TRAITS } from "../provenance/control-notice-heads.js";

describe("control marker inventory", () => {
  it("maps every registered marker to a structured family", () => {
    for (const [marker, kind] of Object.entries(MARKER_SIGNAL_KINDS)) {
      const signal = resolveControlSignal({
        key: "inventory",
        content: `[${marker}] body`
      });
      expect(signal.kind, marker).toBe(kind);
    }
    expect(resolveControlSignal({ key: "x", content: "[RECOVERY MODE: no_mutate] fix" }).kind).toBe(
      "recovery"
    );
    expect(resolveControlSignal({ key: "x", content: "[BLOCKED: path_boundary] stop" }).kind).toBe(
      "safety_block"
    );
    expect(
      resolveControlSignal({ key: "x", content: "[POLICY STEER]\n[STEER] This call ran." }).kind
    ).toBe("recovery");
    expect(resolveControlSignal({ key: "x", content: "[STEER] This call ran." }).kind).toBe(
      "recovery"
    );
    // Routing steers that command the next call must be able to dominate.
    expect(resolveControlSignal({ key: "x", content: "[WEB COLLECTION MODE] body" }).kind).toBe(
      "recovery"
    );
    expect(resolveControlSignal({ key: "x", content: "[TURN EFFICIENCY] body" }).kind).toBe(
      "optimization_nudge"
    );
  });

  it("keeps traits only on registered heads", () => {
    const heads = new Set(HARNESS_NOTICE_HEADS);
    expect(Object.keys(NOTICE_HEAD_TRAITS).filter((head) => !heads.has(head))).toEqual([]);
  });

  it("treats unregistered markers as informational unless they carry a command family", () => {
    const note = resolveControlSignal({
      key: "context:0",
      content: "[ATTACHMENT_EVIDENCE]\npath=`uploads/a.csv`"
    });
    expect(note.kind).toBe("informational_note");
    expect(note.dominant).toBe(false);
    const unknown = resolveControlSignal({
      key: "post-effect:0",
      content: "[PROJECT CONTRACTS] keep"
    });
    expect(unknown.kind).toBe("informational_note");
  });
});
