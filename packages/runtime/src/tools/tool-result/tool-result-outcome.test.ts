import { describe, expect, it } from "vitest";

import { formatErrorEnvelope } from "./tool-result-envelope.js";
import {
  classifyToolResultOutcome,
  isPresentedToolResultError,
  isToolResultClearSuccess,
  isToolResultFailure,
  looksLikePolicyBlockContent,
  withToolResultChrome,
  declaresCancelledResult
} from "./tool-result-outcome.js";

describe("tool-result-outcome", () => {
  it("classifies policy blocks by prefix only", () => {
    expect(looksLikePolicyBlockContent("[BLOCKED: high-rung] x")).toBe(true);
    expect(looksLikePolicyBlockContent("[DISCOVERY CRAFT] rejected")).toBe(true);
    expect(classifyToolResultOutcome("[BLOCKED: x]").status).toBe("blocked");
    expect(isToolResultFailure("[BLOCKED: x]")).toBe(true);
    expect(isToolResultClearSuccess("[BLOCKED: x]")).toBe(false);
  });

  it("reads the not_run answer of a call the harness did not run as blocked", () => {
    const answer = '[TOOL OUTCOME] status=not_run code=verify_repeat_cached path="a.html"\nDone.';
    expect(looksLikePolicyBlockContent(answer)).toBe(true);
    expect(classifyToolResultOutcome(answer).status).toBe("blocked");
    expect(looksLikePolicyBlockContent("[TOOL OUTCOME] status=ok note=host_upgrade")).toBe(false);
  });

  it("uses top-level success/ok and ignores embedded dump substrings", () => {
    expect(classifyToolResultOutcome(JSON.stringify({ success: true })).status).toBe("success");
    expect(classifyToolResultOutcome(JSON.stringify({ success: false })).status).toBe("failure");
    expect(
      classifyToolResultOutcome('## Exploration\nconst x = { "success": false };\n').status
    ).toBe("unknown");
    expect(isToolResultClearSuccess('## Exploration\nconst x = { "success": false };\n')).toBe(
      true
    );
  });

  it("does not treat success:true + error field as failure", () => {
    expect(
      classifyToolResultOutcome(JSON.stringify({ success: true, error: "ignored" })).status
    ).toBe("success");
    expect(isToolResultFailure(JSON.stringify({ success: true, error: "ignored" }))).toBe(false);
  });

  it("treats success:true with console_errors as failure", () => {
    expect(
      classifyToolResultOutcome(
        JSON.stringify({ success: true, console_errors: ["Unexpected token '}'"] })
      ).status
    ).toBe("failure");
  });

  it("treats shell success:true with non-zero exit as failure", () => {
    expect(
      classifyToolResultOutcome(JSON.stringify({ success: true, status: "failed", exit_code: 1 }))
        .status
    ).toBe("failure");
  });

  it("treats bare top-level error without success as failure", () => {
    expect(classifyToolResultOutcome(JSON.stringify({ error: "boom" })).status).toBe("failure");
  });

  it("treats TODO GATE copy as a policy block", () => {
    expect(looksLikePolicyBlockContent("[TODO GATE] Cannot mark verify steps complete.")).toBe(
      true
    );
    expect(
      classifyToolResultOutcome(
        "[TODO GATE] Run workspace_verify_project before marking verify todos complete."
      ).status
    ).toBe("blocked");
  });

  it("classifies OK:/Failed: chrome and legacy glyphs for restored sessions", () => {
    expect(classifyToolResultOutcome("OK: Web smoke passed").status).toBe("success");
    expect(classifyToolResultOutcome("Failed: Browser verify failed").status).toBe("failure");
    expect(classifyToolResultOutcome("[✓] Web smoke passed").status).toBe("success");
    expect(classifyToolResultOutcome("[✗] Browser verify failed").status).toBe("failure");
    expect(classifyToolResultOutcome('## Dump\nconst x = "[✓] not leading";\n').status).toBe(
      "unknown"
    );
  });

  it("lets structured ok outcomes override Failed: display chrome", () => {
    expect(isPresentedToolResultError("Failed: Edit failed", { status: "ok" })).toBe(false);
    expect(isPresentedToolResultError("Failed: Edit failed", { status: "error" })).toBe(true);
    expect(isPresentedToolResultError("Failed: Edit failed")).toBe(true);
  });

  it("does not let invocation ok launder a structured check failure", () => {
    const failedVerify = JSON.stringify({
      success: false,
      error: "Console errors detected.",
      summary: "Browser verify failed — ROOT CAUSE"
    });
    expect(isPresentedToolResultError(failedVerify, { status: "ok" })).toBe(true);
    expect(
      isPresentedToolResultError(
        "Failed: Browser verify failed — ROOT CAUSE",
        { status: "ok" },
        failedVerify
      )
    ).toBe(true);
    expect(
      classifyToolResultOutcome(
        `${failedVerify}\n\n[Verify screenshot attached for vision: /tmp/x.png]`
      ).status
    ).toBe("failure");
  });

  describe("content-returning tools", () => {
    const READ_BODIES = [
      JSON.stringify({ error: "Etwas ist schiefgelaufen" }, null, 2),
      JSON.stringify({ ok: false }),
      JSON.stringify({ success: false, name: "fixture" }),
      "error: connection refused\nretrying in 5s",
      '{"status": "failed", "exit_code": 2}'
    ];

    it.each(READ_BODIES)("reads a file whose text is %j as a success", (body) => {
      for (const tool of ["workspace_read", "workspace_read_skeleton", "workspace_read_symbol"]) {
        expect(classifyToolResultOutcome(body, tool).status).not.toBe("failure");
        expect(isToolResultFailure(body, tool)).toBe(false);
      }
    });

    it("still reads the same text as a failure from a tool without a content body", () => {
      expect(isToolResultFailure(READ_BODIES[0]!, "workspace_ls")).toBe(true);
    });

    it("keeps the failures the handler and harness write on purpose", () => {
      const missing = formatErrorEnvelope("not_found", "a.md", "File does not exist");
      expect(isToolResultFailure(missing, "workspace_read")).toBe(true);
      expect(
        isToolResultFailure(withToolResultChrome("failure", "bad view"), "workspace_read")
      ).toBe(true);
      expect(
        isToolResultFailure("[tool workspace_read execution failed: boom]", "workspace_read")
      ).toBe(true);
      expect(
        isToolResultFailure(
          JSON.stringify({ success: false, error: "bad args", code: "invalid_args" }),
          "workspace_read"
        )
      ).toBe(true);
      expect(isToolResultFailure("[BLOCKED: x]", "workspace_read")).toBe(true);
    });
  });
});

describe("declaresCancelledResult", () => {
  it("reads a top-level cancelled flag, nothing else", () => {
    expect(
      declaresCancelledResult(JSON.stringify({ success: false, cancelled: true, message: "x" }))
    ).toBe(true);
    expect(declaresCancelledResult(JSON.stringify({ success: false, error: "x" }))).toBe(false);
    expect(
      declaresCancelledResult(JSON.stringify({ success: true, data: { cancelled: true } }))
    ).toBe(false);
    expect(declaresCancelledResult("The request was cancelled.")).toBe(false);
  });
});
