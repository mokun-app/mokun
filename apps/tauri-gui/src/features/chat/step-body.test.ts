import { describe, expect, it } from "vitest";
import type { ChatMessage, ChatStepView } from "../../domain/presentation.js";
import {
  detailIsCode,
  failureHeadline,
  finishedRowDetail,
  resolveRowBody,
  resolveStepBody
} from "./step-body.js";

const step = { id: "s1", kind: "tool", phase: "completed", title: "Read file" } as ChatStepView;

function messageWith(detail: Record<string, unknown>): ChatMessage {
  return { id: "m1", role: "tool", text: "", presentation: { detail } } as unknown as ChatMessage;
}

describe("resolveStepBody", () => {
  it("offers no body for a detail that is only whitespace", () => {
    const detail = { output: { preview: "  \n", truncated: false }, failure: " " };
    expect(resolveStepBody(step, messageWith(detail))).toBeNull();
  });

  it("offers the output of a read", () => {
    const detail = { output: { preview: "1: alpha\n2: beta", truncated: false } };
    expect(resolveStepBody(step, messageWith(detail))?.detail?.output?.preview).toContain("alpha");
  });
});

describe("failureHeadline", () => {
  const body = (detail: Record<string, unknown>) => resolveStepBody(step, messageWith(detail));

  it("is the failure's first line", () => {
    expect(failureHeadline(body({ failure: "Code: E_SAMPLE\nAnchor: render(" }))).toBe(
      "Code: E_SAMPLE"
    );
  });

  it("is the failed check that says why when the run has no failure text", () => {
    const checks = [
      { label: "Menu opens", passed: true },
      { label: "Price toggle", passed: false, note: "returned false" }
    ];
    expect(failureHeadline(body({ checks }))).toBe("Price toggle: returned false");
    const code = [{ label: "#plan .tier", code: true, passed: false, note: "not found" }];
    expect(failureHeadline(body({ checks: code }))).toBe("not found");
    expect(
      failureHeadline(body({ checks: [{ label: "Price toggle", passed: false }] }))
    ).toBeNull();
  });
});

describe("resolveRowBody", () => {
  const empty = () => null;

  it("has no body without output", () => {
    expect(resolveRowBody([step], empty)).toBeNull();
  });

  it("keeps one body per member that has output", () => {
    const withOutput = { ...step, id: "s2", toolCallId: "c2" } as ChatStepView;
    const message = messageWith({ output: { preview: "alpha", truncated: false } });
    const body = resolveRowBody([step, withOutput], (id) => (id === "c2" ? message : null));
    expect(body?.bodies).toHaveLength(1);
  });

  describe("a running member", () => {
    const running = { ...step, phase: "running", toolName: "shell_exec" } as ChatStepView;

    it("opens the command and what it printed so far", () => {
      const body = resolveRowBody(
        [{ ...running, command: "$ npm test", liveOutput: "suite a passed\nsuite b passed" }],
        empty
      );
      expect(body?.bodies[0]?.detail?.output).toEqual({
        preview: "suite a passed\nsuite b passed",
        truncated: false,
        command: "npm test"
      });
    });

    it("opens the output of any running tool, without a command line", () => {
      const body = resolveRowBody(
        [{ ...running, toolName: "transcribe_audio", command: "ignored", liveOutput: "segment 3" }],
        empty
      );
      expect(body?.bodies[0]?.detail?.output).toEqual({ preview: "segment 3", truncated: false });
    });

    it("has nothing to open before the tool printed", () => {
      const silent = { ...running, toolName: "workspace_read" } as ChatStepView;
      expect(resolveRowBody([silent], empty)).toBeNull();
    });
  });
});

describe("finishedRowDetail", () => {
  const base = {
    id: "s",
    kind: "tool" as const,
    phase: "completed" as const,
    title: "Ran npm test",
    summary: "Ran npm test",
    icon: "terminal" as const
  };

  it("names the written file", () => {
    expect(
      finishedRowDetail(
        { ...base, icon: "write", title: "Edited src/a/totals.ts", targetPath: "src/a/totals.ts" },
        null
      )
    ).toBe("totals.ts");
  });

  it("prefers the runtime subtitle, then a summary that adds to the title", () => {
    expect(finishedRowDetail({ ...base, subtitle: "totals" }, null)).toBe("totals");
    expect(finishedRowDetail({ ...base, summary: "3 files" }, null)).toBe("3 files");
  });

  it("never falls back to the shell command", () => {
    expect(finishedRowDetail({ ...base, command: "$ npm test -- totals\nmore" }, null)).toBeNull();
    expect(finishedRowDetail(base, null)).toBeNull();
  });
});

describe("row parts", () => {
  const base = {
    id: "s",
    kind: "tool" as const,
    phase: "completed" as const,
    title: "Searched",
    summary: "",
    icon: "search" as const
  };

  it("draws a path, URL or host in code", () => {
    expect(detailIsCode([{ ...base, targetPath: "src/a.ts" }], "a.ts")).toBe(true);
    expect(detailIsCode([base], "https://garden.example/compost")).toBe(true);
    expect(detailIsCode([base], "garden.example")).toBe(true);
    expect(detailIsCode([base], "compost basics")).toBe(false);
  });

  it("draws a folded call's targets in code only when every call names a file", () => {
    const file = { ...base, targetPath: "src/a.ts" };
    expect(detailIsCode([file, { ...base, targetPath: "src/b.ts" }], "a.ts, b.ts")).toBe(true);
    expect(detailIsCode([file, base], "a.ts, compost basics")).toBe(false);
    expect(detailIsCode([], "compost basics")).toBe(false);
  });
});
