import { describe, expect, it } from "vitest";

import {
  isInvalidOutputDiscardCode,
  classifyChatTurnUserIntent,
  isSoftContinueDiscardCode,
  isVisibleWithdrawCode
} from "./answer-commit-policy.js";

describe("classifyChatTurnUserIntent", () => {
  it("reads the snapshot act class only — no words of the user", () => {
    expect(classifyChatTurnUserIntent("ask")).toBe("ask");
    for (const actClass of [
      "until_done",
      "bounded_act",
      "greenfield_build",
      "bug_report"
    ] as const) {
      expect(classifyChatTurnUserIntent(actClass)).toBe("act");
    }
  });

  it("counts a turn without a snapshot as an act", () => {
    expect(classifyChatTurnUserIntent()).toBe("act");
  });
});

describe("withdraw code policy", () => {
  it("marks plan recoveries as soft-continue", () => {
    expect(isSoftContinueDiscardCode("text_only_tool_plan")).toBe(true);
    expect(isSoftContinueDiscardCode("narrated_missing_tool")).toBe(true);
    expect(isSoftContinueDiscardCode("open_work_incomplete")).toBe(true);
    expect(isSoftContinueDiscardCode("surface_miss")).toBe(true);
    expect(isSoftContinueDiscardCode("tool_surface_missing")).toBe(true);
    expect(isVisibleWithdrawCode("verification_incomplete")).toBe(true);
    expect(isVisibleWithdrawCode("text_only_tool_plan")).toBe(false);
  });
});

describe("isInvalidOutputDiscardCode", () => {
  it("takes back only output that is not an answer", () => {
    for (const code of [
      "xml-tool-remnant",
      "stream_repetition",
      "steering_echo",
      "fabricated_tool_result"
    ]) {
      expect(isInvalidOutputDiscardCode(code)).toBe(true);
    }
  });

  it("keeps not-done-yet answers the user already saw", () => {
    for (const code of [
      "text_only_no_action",
      "verification_incomplete",
      "open_work_incomplete",
      "background_shell_pending",
      "unverified_numbers",
      "web_collection_redirect",
      "stop_hook_blocked",
      undefined
    ]) {
      expect(isInvalidOutputDiscardCode(code)).toBe(false);
    }
  });
});
