/**
 * A1 — the partial-deliverable block must be resolvable by the exit the harness
 * itself promises ("re-run the deliverable tool with corrected canonical
 * input"), including when the correction changes the target.
 */
import { describe, expect, it } from "vitest";

import { recordDeliverableFidelity } from "./recovery/recovery-facade.js";
import type { ToolOutcomePresentation } from "../airlock/types.js";

const partial: ToolOutcomePresentation = {
  status: "ok_partial",
  fidelity: {
    requested: { slides: 8 },
    delivered: { slides: 5 },
    dropped: [{ what: "3 slides", why: "invalid input", remedy: "send valid slide objects" }],
    normalizations: []
  }
};
const ok: ToolOutcomePresentation = { status: "ok" };
const failed: ToolOutcomePresentation = { status: "error" };

function host() {
  return { unresolvedPartialDeliverables: new Map<string, ToolOutcomePresentation>() };
}

describe("partial deliverable blocks clear on the promised exit (A1)", () => {
  it("clears when the tool is re-run against the same target", () => {
    const h = host();
    recordDeliverableFidelity(
      h,
      "create_presentation",
      partial,
      JSON.stringify({ path: "deck.pptx" })
    );
    expect(h.unresolvedPartialDeliverables.size).toBe(1);

    recordDeliverableFidelity(h, "create_presentation", ok, JSON.stringify({ path: "deck.pptx" }));
    expect(h.unresolvedPartialDeliverables.size).toBe(0);
  });

  it("clears when the correction changed the target and nothing else is open", () => {
    const h = host();
    // `path` is optional on create_artifact, so the key is the model's title.
    recordDeliverableFidelity(h, "create_artifact", partial, JSON.stringify({ title: "Q3 Draft" }));
    expect(h.unresolvedPartialDeliverables.size).toBe(1);

    // The model takes the exit literally and corrects its input — including
    // the title. Before this fix the old key stayed forever.
    recordDeliverableFidelity(h, "create_artifact", ok, JSON.stringify({ title: "Q3 Report" }));
    expect(h.unresolvedPartialDeliverables.size).toBe(0);
  });

  it("keeps per-target strictness while several targets of one tool are open", () => {
    const h = host();
    recordDeliverableFidelity(
      h,
      "create_presentation",
      partial,
      JSON.stringify({ path: "a.pptx" })
    );
    recordDeliverableFidelity(
      h,
      "create_presentation",
      partial,
      JSON.stringify({ path: "b.pptx" })
    );
    expect(h.unresolvedPartialDeliverables.size).toBe(2);

    // Ambiguous: a success cannot be attributed, so only the exact match clears.
    recordDeliverableFidelity(h, "create_presentation", ok, JSON.stringify({ path: "c.pptx" }));
    expect(h.unresolvedPartialDeliverables.size).toBe(2);

    recordDeliverableFidelity(h, "create_presentation", ok, JSON.stringify({ path: "a.pptx" }));
    expect([...h.unresolvedPartialDeliverables.keys()]).toEqual(["create_presentation:b.pptx"]);
  });

  it("does not let one tool's success clear another tool's block", () => {
    const h = host();
    recordDeliverableFidelity(
      h,
      "create_presentation",
      partial,
      JSON.stringify({ path: "deck.pptx" })
    );
    recordDeliverableFidelity(h, "create_document", ok, JSON.stringify({ path: "report.docx" }));
    expect([...h.unresolvedPartialDeliverables.keys()]).toEqual(["create_presentation:deck.pptx"]);
  });

  it("an outright failure does not clear the block", () => {
    const h = host();
    recordDeliverableFidelity(
      h,
      "create_presentation",
      partial,
      JSON.stringify({ path: "deck.pptx" })
    );
    recordDeliverableFidelity(
      h,
      "create_presentation",
      failed,
      JSON.stringify({ path: "deck.pptx" })
    );
    expect(h.unresolvedPartialDeliverables.size).toBe(1);
  });

  it("clears when a follow-up write to the same file adds the missing items (edit_document)", () => {
    // Session e9ca221d: the model appended the dropped chapters with edit_document;
    // keyed by create arguments, the block stayed and forced a re-create that
    // overwrote the repair.
    const h = host();
    const file = "artifacts/documents/Hausarbeit.docx";
    recordDeliverableFidelity(
      h,
      "create_document",
      partial,
      JSON.stringify({ title: "Hausarbeit" }),
      JSON.stringify({ success: true, path: file, writtenPaths: [file, `${file}.spec.json`] })
    );
    expect([...h.unresolvedPartialDeliverables.keys()]).toEqual([`create_document:${file}`]);

    recordDeliverableFidelity(
      h,
      "edit_document",
      ok,
      JSON.stringify({ path: file, ops: [] }),
      JSON.stringify({ success: true, status: "ok", path: file, writtenPaths: [file] })
    );
    expect(h.unresolvedPartialDeliverables.size).toBe(0);
  });

  it("a write to a different file or a write that changed nothing keeps the block", () => {
    const h = host();
    const file = "artifacts/documents/Hausarbeit.docx";
    recordDeliverableFidelity(
      h,
      "create_document",
      partial,
      JSON.stringify({ title: "Hausarbeit" }),
      JSON.stringify({ success: true, path: file, writtenPaths: [file] })
    );
    recordDeliverableFidelity(
      h,
      "edit_document",
      ok,
      JSON.stringify({ path: "other.docx" }),
      JSON.stringify({ success: true, path: "other.docx", writtenPaths: ["other.docx"] })
    );
    recordDeliverableFidelity(
      h,
      "edit_document",
      failed,
      JSON.stringify({ path: file }),
      JSON.stringify({ success: false, status: "no-change", path: file, writtenPaths: [] })
    );
    expect(h.unresolvedPartialDeliverables.size).toBe(1);
  });

  it("ignores tools that are not deliverable producers", () => {
    const h = host();
    recordDeliverableFidelity(h, "workspace_create", partial, JSON.stringify({ path: "a.ts" }));
    expect(h.unresolvedPartialDeliverables.size).toBe(0);
  });
});
