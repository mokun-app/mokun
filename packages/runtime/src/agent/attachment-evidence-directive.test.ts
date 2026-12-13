import { describe, expect, it } from "vitest";
import { buildAttachmentEvidenceDirective } from "./attachment-evidence-directive.js";
import type { AttachmentEvidenceTarget } from "./attachment-evidence-policy.js";

const FACT_BUDGET_BYTES = 1_800;

function screenshots(count: number): AttachmentEvidenceTarget[] {
  return Array.from({ length: count }, (_, index) => {
    const name = `screen-${String(index + 1).padStart(2, "0")}.png`;
    return {
      path: `uploads/current/${name}`,
      filename: name,
      kind: "image" as const,
      visionState: "available" as const
    };
  });
}

function reports(count: number): AttachmentEvidenceTarget[] {
  return Array.from({ length: count }, (_, index) => ({
    path: `uploads/current/report-${index}.pdf`,
    filename: `report-${index}.pdf`,
    kind: "document" as const,
    documentKind: "pdf" as const,
    sourceLabel: `A${index + 1}`,
    truncated: true,
    disclosedUnitCount: 3,
    totalUnitCount: 40 + index
  }));
}

describe("buildAttachmentEvidenceDirective overflow", () => {
  it("is unchanged while the full manifest fits the budget", () => {
    const text = buildAttachmentEvidenceDirective(screenshots(3))!;
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(FACT_BUDGET_BYTES);
    expect(text).toContain("pixels=yes");
    expect(text).not.toContain("omitted for space");
  });

  it("keeps all 30 image paths, drops rules first and never points at DOC_CONTEXT", () => {
    const targets = [
      ...screenshots(29),
      {
        path: "uploads/current/hidden-pixels.png",
        filename: "hidden-pixels.png",
        kind: "image" as const,
        visionState: "unavailable" as const
      }
    ];
    const text = buildAttachmentEvidenceDirective(targets)!;
    for (const target of targets) expect(text).toContain(`path=\`${target.path}\``);
    expect(text).not.toContain("DOC_CONTEXT");
    expect(text).not.toContain("more attachment");
    expect(text).not.toContain("you cannot see that image");
    expect(text).toContain("omitted for space");
    expect(buildAttachmentEvidenceDirective(targets)).toBe(text);
  });

  it("never shortens a long path", () => {
    const path = `/Users/alice/Projects/${"a-long-project-folder-name-".repeat(10)}/uploads/logo.svg`;
    const text = buildAttachmentEvidenceDirective([
      { path, filename: "logo.svg", kind: "document", extractionOutcome: "unavailable" }
    ])!;
    expect(text).toContain(`path=\`${path}\``);
  });

  it("keeps facts on the leading rows and identity on the rest", () => {
    const targets = [...reports(10), ...screenshots(12)];
    const lines = buildAttachmentEvidenceDirective(targets)!.split("\n");
    for (const target of targets) {
      expect(lines.some((line) => line.includes(`path=\`${target.path}\``))).toBe(true);
    }
    const rowOf = (name: string) => lines.find((line) => line.includes(`\`${name}\``))!;
    expect(rowOf("report-0.pdf")).toContain("inline=partial 3/40");
    expect(rowOf("screen-12.png")).not.toContain("{");
    const firstShortened = lines.findIndex((line) => line.startsWith("- (") && !line.includes("{"));
    const lastFull = lines.map((line) => line.includes("{")).lastIndexOf(true);
    expect(lastFull).toBeLessThan(firstShortened);
  });

  it("keeps a failure row, without a path, when the manifest overflows", () => {
    const text = buildAttachmentEvidenceDirective(screenshots(30), {
      failures: [
        { label: "lost-scan.pdf", code: "attachment_file_missing", message: "File vanished" }
      ]
    })!;
    const row = text.split("\n").find((line) => line.includes("`lost-scan.pdf`"))!;
    expect(row).toContain("(unavailable)");
    expect(row).toContain("status=attachment_file_missing");
    expect(row).not.toContain("path=");
    expect(text).not.toContain("do not search the workspace");
    expect(text).toContain("path=`uploads/current/screen-30.png`");
  });
});
