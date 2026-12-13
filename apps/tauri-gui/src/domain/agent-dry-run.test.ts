import { describe, expect, it } from "vitest";

import {
  readDryRunAsk,
  readGrantSuggestions,
  readTriggerPreview,
  readTriggerSummaries,
  readWouldDo
} from "./agent-dry-run.js";

describe("agent dry run decoders", () => {
  it("reads simulated calls and drops malformed ones", () => {
    expect(
      readWouldDo([
        {
          tool: "workspace_delete",
          label: "Deleting",
          access: "delete",
          rule: "Delete(//a/**)",
          argsSummary: "x"
        },
        { label: "no tool" }
      ])
    ).toEqual([
      {
        tool: "workspace_delete",
        label: "Deleting",
        access: "delete",
        rule: "Delete(//a/**)",
        argsSummary: "x"
      }
    ]);
    expect(readWouldDo(undefined)).toEqual([]);
  });

  it("reads a skipped MCP call, which has no access", () => {
    expect(
      readWouldDo([
        { tool: "mcp_mail_send", label: "Send mail", rule: "mcp__mail__send", argsSummary: "to a" }
      ])
    ).toEqual([
      { tool: "mcp_mail_send", label: "Send mail", rule: "mcp__mail__send", argsSummary: "to a" }
    ]);
  });

  it("reads a dry run's question: the hint only when it is a known claim, the arguments when present", () => {
    expect(readDryRunAsk({ hint: "reads", argsSummary: "inbox" })).toEqual({
      hint: "reads",
      argsSummary: "inbox"
    });
    expect(readDryRunAsk({ hint: "safe" })).toEqual({});
    expect(readDryRunAsk({})).toEqual({});
    expect(readDryRunAsk(undefined)).toBeUndefined();
  });

  it("reads grant suggestions", () => {
    expect(
      readGrantSuggestions([
        { rule: "WebFetch", basis: "domains", count: 3, examples: ["a.org", 1] },
        {}
      ])
    ).toEqual([{ rule: "WebFetch", basis: "domains", count: 3, examples: ["a.org"] }]);
  });

  it("reads trigger summaries in order", () => {
    expect(readTriggerSummaries([{ summary: "Weekdays at 07:00" }, {}, "x"])).toEqual([
      "Weekdays at 07:00",
      "",
      ""
    ]);
  });

  it("reads a trigger preview", () => {
    expect(
      readTriggerPreview({
        success: true,
        valid: true,
        summary: "S",
        next: ["2026-11-09T07:00:00.000Z", 3]
      })
    ).toEqual({ valid: true, summary: "S", next: ["2026-11-09T07:00:00.000Z"] });
    expect(
      readTriggerPreview({ success: true, valid: false, error: "cron: bad", summary: "", next: [] })
    ).toMatchObject({ valid: false, error: "cron: bad" });
    expect(readTriggerPreview({ success: false })).toBeNull();
  });
});
