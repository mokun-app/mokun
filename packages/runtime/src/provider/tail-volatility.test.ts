import { describe, expect, it } from "vitest";

import {
  classifyTailVolatility,
  compareTailVolatility,
  isAttachmentContextBlock,
  isDerivedContextTailBlock
} from "./tail-volatility.js";

describe("tail volatility (4-10)", () => {
  it("ranks session state / budget / tracker highest", () => {
    expect(classifyTailVolatility("## SESSION CONTEXT (harness)\nTurn 3")).toBe(2);
    expect(classifyTailVolatility("[CONTEXT BUDGET — 66% of ~20,000 tokens] …")).toBe(2);
    expect(classifyTailVolatility("[TASK TRACKER]\n- [ ] do the thing")).toBe(2);
    expect(classifyTailVolatility("x", "session-manifest")).toBe(2);
    expect(classifyTailVolatility("x", "context-budget")).toBe(2);
  });

  it("ranks tool context / research / workplan medium", () => {
    expect(classifyTailVolatility("[TOOL CONTEXT]\ninventory …")).toBe(1);
    expect(classifyTailVolatility("[RESEARCH MODE] …")).toBe(1);
    expect(classifyTailVolatility("[WORKPLAN — HOST NORMALIZED] …")).toBe(1);
    expect(classifyTailVolatility("x", "task-nudge")).toBe(1);
  });

  it("ranks other blocks lowest (stable-first)", () => {
    expect(classifyTailVolatility("[PROJECT CONTRACTS] …")).toBe(0);
    expect(classifyTailVolatility("model family hint")).toBe(0);
    expect(classifyTailVolatility("x", "occupancy")).toBe(0);
    expect(isDerivedContextTailBlock("[WORKSPACE OCCUPANCY] empty.", "occupancy")).toBe(true);
  });

  it("sorts stable before volatile", () => {
    const items = [
      { content: "[TASK TRACKER]\ntodos", key: "todo" },
      { content: "[PROJECT CONTRACTS] …", key: "post-effect:0" },
      { content: "[TOOL CONTEXT]\ninventory", key: "tool" },
      { content: "## SESSION CONTEXT\nTurn 9", key: "session-manifest" }
    ];
    const sorted = [...items].sort(compareTailVolatility);
    expect(sorted.map((i) => i.key)).toEqual(["post-effect:0", "tool", "todo", "session-manifest"]);
  });

  it("recognizes attachment markers nested in collapsed submit context", () => {
    const collapsed = [
      "[TURN CONTROL CONTEXT]",
      "[DOC_CONTEXT]",
      "path=uploads/new-chat/current/report.csv",
      "[ATTACHMENT_EVIDENCE]",
      "call run_analysis directly"
    ].join("\n\n");

    expect(isAttachmentContextBlock(collapsed, "context:0")).toBe(true);
    expect(isAttachmentContextBlock(collapsed, "post-effect:0")).toBe(false);
  });

  it("does not protect a large nested document preview just because it has a manifest", () => {
    const preview = [
      "[TURN CONTROL CONTEXT]",
      "[DOC_CONTEXT]",
      '<document path="uploads/current/report.csv">',
      "x".repeat(5_000),
      "</document>",
      "[ATTACHMENT_EVIDENCE]",
      "- (document) `report.csv` → path=`uploads/current/report.csv`"
    ].join("\n");

    expect(isAttachmentContextBlock(preview, "context:0")).toBe(false);
  });

  it("classifies wrapped map / TOOL CONTEXT as derived context, not steering", () => {
    expect(isDerivedContextTailBlock("[TOOL CONTEXT]\ninventory")).toBe(true);
    expect(isDerivedContextTailBlock("## PROJECT MAP (harness-enforced)\npaths")).toBe(true);
    expect(
      isDerivedContextTailBlock(
        "<system-reminder>\n<!--mokun-cx:cx-test-->\n[TOOL CONTEXT]\ninventory\n</system-reminder>"
      )
    ).toBe(true);
    expect(isDerivedContextTailBlock("[RECOVERY MODE: explore_exhausted] stop rereading")).toBe(
      false
    );
    expect(isDerivedContextTailBlock("[TASK TRACKER]\n- [ ] fix it")).toBe(false);
    expect(isDerivedContextTailBlock("x".repeat(40))).toBe(false);
    expect(classifyTailVolatility("<system-reminder>\n[TOOL CONTEXT]\nx\n</system-reminder>")).toBe(
      1
    );
  });
});
