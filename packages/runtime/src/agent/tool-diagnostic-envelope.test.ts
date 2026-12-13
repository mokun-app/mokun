import { describe, expect, it } from "vitest";

import {
  diagnosticAlternateActionsForReplace,
  diagnosticNextActionForReplace,
  isLargeReplaceNeedle
} from "./tool-diagnostic-envelope.js";
import { buildReplaceDiagnosticError } from "../tools/workspace-write/replace-diagnostic-error.js";
import { parseToolDiagnosticEnvelope } from "./tool-diagnostic-envelope.js";

const block = (lines: number) =>
  Array.from({ length: lines }, (_, i) => `<li>item ${i}</li>`).join("\n");

describe("match_miss escalation by needle size", () => {
  it("treats a retyped block as large and a short needle as small", () => {
    expect(isLargeReplaceNeedle(block(60))).toBe(true);
    expect(isLargeReplaceNeedle(block(3))).toBe(false);
    expect(isLargeReplaceNeedle(undefined)).toBe(false);
  });

  it("points a large miss at the anchored range edit, not at pasting bytes", () => {
    const input = {
      kind: "match_miss" as const,
      path: "deck.html",
      hasSuggestedOldString: true,
      largeNeedle: true,
      offered: new Set(["workspace_edit_anchored"])
    };
    expect(diagnosticNextActionForReplace(input)).toBe("use_anchored_range_edit");
    expect(diagnosticAlternateActionsForReplace(input).join(" ")).toContain(
      "do not retype the block"
    );
  });

  it("keeps the paste-suggestion ladder for a small needle", () => {
    expect(
      diagnosticNextActionForReplace({
        kind: "match_miss",
        path: "deck.html",
        hasSuggestedOldString: true
      })
    ).toBe("paste_suggested_old_string");
  });

  it("builds the envelope from the failed old_string size", () => {
    const make = (oldString: string) =>
      parseToolDiagnosticEnvelope(
        buildReplaceDiagnosticError({
          relativePath: "deck.html",
          label: "workspace_replace failed: old_string not found in deck.html",
          kind: "match_miss",
          diagnosis: "content after line 1 diverges",
          preview: "",
          suggestedOldString: "<main>",
          oldString,
          offered: new Set(["workspace_edit_anchored"])
        }).message
      );
    expect(make(block(60))?.nextAction).toBe("use_anchored_range_edit");
    expect(make(block(2))?.nextAction).toBe("paste_suggested_old_string");
  });
});
