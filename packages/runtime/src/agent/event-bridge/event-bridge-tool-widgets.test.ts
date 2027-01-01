import { describe, expect, it } from "vitest";

import { handleInlineWidgetTool } from "../../tools/definitions/handlers/inline-widget-handlers.js";
import { extractArtifactQualityWidget, extractInlineWidget } from "./event-bridge-tool-widgets.js";

describe("extractInlineWidget", () => {
  it("draws a chart widget in host ink and drops the spec from the stored widget", () => {
    const output = handleInlineWidgetTool("create_inline_widget", {
      kind: "chart",
      title: "Umsatz",
      chart: { type: "line", categories: ["Jan", "Feb"], series: [{ name: "s", values: [1, 2] }] },
      replies: ["Als Tabelle"]
    })!;
    const widget = extractInlineWidget(output);
    expect(widget?.kind).toBe("chart");
    expect(widget?.chartSvg).toMatch(/^<svg /);
    expect(widget?.chartSvg).toContain('fill="currentColor"');
    expect(widget?.chartSvg).not.toContain("#FFFFFF");
    expect(widget).not.toHaveProperty("chart");
    expect(widget?.replies).toEqual(["Als Tabelle"]);
  });

  it("keeps reply targets of ordinary widgets and rejects unknown kinds", () => {
    const output = handleInlineWidgetTool("create_inline_widget", {
      kind: "cards",
      title: "Optionen",
      items: [{ title: "A", reply: "Nimm A" }]
    })!;
    expect(extractInlineWidget(output)?.items?.[0]?.reply).toBe("Nimm A");
    const withHookText = `${output}\n\n[Project hook context]\nchecked`;
    expect(extractInlineWidget(withHookText)?.items?.[0]?.reply).toBe("Nimm A");
    expect(
      extractInlineWidget(JSON.stringify({ inlineWidget: { kind: "radar", title: "x" } }))
    ).toBeUndefined();
  });

  it("marks an artifact QA verdict with its role instead of relying on the title", () => {
    const output = JSON.stringify({
      path: "artifacts/demo/index.html",
      quality: { score: 82, checks: [{ id: "contrast", status: "warn", message: "Low contrast" }] }
    });
    const widget = extractArtifactQualityWidget(output, "validate_artifact");
    expect(widget?.role).toBe("artifact_quality");
    expect(widget?.kind).toBe("checklist");
  });
});
