import { describe, expect, it } from "vitest";

import { formatOpenWorkAcceptedNote } from "../done-arbitration.js";
import {
  HARNESS_STOP_MAX_TURNS,
  HARNESS_STOP_QA_GATE
} from "../../display-catalog/harness-stop.js";
import { resolveTurnEnding } from "./turn-ending.js";

describe("resolveTurnEnding", () => {
  it("carries a blocked answer's stop code and its stop line as data", () => {
    const text = `${HARNESS_STOP_QA_GATE(3)}\n\nFailing check: vitest`;
    expect(resolveTurnEnding(text, { blocked: true, openWorkNote: "" })).toEqual({
      stopCode: "verification_failing",
      harnessBlocks: [{ kind: "stop", code: "verification_failing", args: { attempts: 3 } }]
    });
  });

  it("decodes no stop from an answer that was not blocked", () => {
    expect(
      resolveTurnEnding(HARNESS_STOP_MAX_TURNS(40), { blocked: false, openWorkNote: "" })
    ).toEqual({});
  });

  it("carries the still-open note this run wrote, when the answer holds it", () => {
    const note = formatOpenWorkAcceptedNote([{ status: "pending", content: "Wire the HUD" }]);
    expect(
      resolveTurnEnding(`Done with the map.\n\n---\n\n${note}`, {
        blocked: false,
        openWorkNote: note
      })
    ).toEqual({
      harnessBlocks: [
        { kind: "open_work", items: [{ status: "pending", content: "Wire the HUD" }], more: 0 }
      ]
    });
    expect(resolveTurnEnding("A later answer.", { blocked: false, openWorkNote: note })).toEqual(
      {}
    );
  });
});
