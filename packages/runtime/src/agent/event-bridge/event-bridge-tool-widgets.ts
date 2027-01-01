/**
 * Inline-widget extraction helpers for `AgentEventBridge`'s tool_result handling.
 * Pure functions — no bridge state — split out to keep the bridge coordinating,
 * not parsing tool output shapes.
 */
import { leadingJsonText } from "../../utils/json-in-text.js";
import { resolveEffectiveArtifactToolName } from "../../tools/artifact/artifact-actions.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type { InlineWidget } from "../../contracts/store-message.js";
import { normalizeChartSpec } from "../../tools/chart/chart-spec.js";
import { chartWithoutTitle, renderChartSvg } from "../../tools/chart/chart-svg.js";
import { INLINE_WIDGET_KINDS } from "../../tools/definitions/handlers/inline-widget-handlers.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function extractInlineWidget(output: string): InlineWidget | undefined {
  try {
    // The inline-widget handler writes this payload; a chart still carries its compact spec.
    const parsed = JSON.parse(leadingJsonText(output)) as {
      inlineWidget?: InlineWidget & { chart?: unknown };
    };
    const widget = parsed.inlineWidget;
    if (!widget || typeof widget !== "object") return undefined;
    const { kind, title } = widget;
    if (typeof kind !== "string" || typeof title !== "string" || !title.trim()) return undefined;
    if (!INLINE_WIDGET_KINDS.has(kind)) return undefined;
    if (kind !== "chart") return widget;
    // The drawing is presentation: the tool result keeps the compact spec, the
    // stored widget the SVG in host ink (the client's text color, light and dark).
    const { chart, ...rest } = widget;
    const spec = normalizeChartSpec(chart);
    if (!spec.ok) return undefined;
    return {
      ...rest,
      chartSvg: renderChartSvg(chartWithoutTitle(spec.spec), undefined, "host")
    };
  } catch (error) {
    noteSuppressedError("event-bridge-tool-widgets.extractInlineWidget", error, "probe");
    return undefined;
  }
}

export function extractArtifactQualityWidget(
  output: string,
  toolName: string,
  args?: Record<string, unknown>
): InlineWidget | undefined {
  if (
    ![
      "create_artifact",
      "update_artifact",
      "create_whiteboard_artifact",
      "validate_artifact"
    ].includes(resolveEffectiveArtifactToolName(toolName, args ?? {}))
  ) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(leadingJsonText(output)) as Record<string, unknown>;
    const quality = parsed.quality as
      | {
          score?: unknown;
          summary?: unknown;
          checks?: unknown;
        }
      | undefined;
    if (!quality || typeof quality !== "object") return undefined;
    // Renderer-owned board markup has no QA verdict to show.
    if ((quality as { kind?: unknown }).kind === "whiteboard-spec") return undefined;
    const score = typeof quality.score === "number" ? quality.score : undefined;
    const checks = Array.isArray(quality.checks) ? quality.checks : [];
    const findings = checks
      .map((check) => check as Record<string, unknown>)
      .filter((check) => check.status === "fail" || check.status === "warn");
    const rows = (
      findings.length > 0 ? findings : checks.map((check) => check as Record<string, unknown>)
    )
      .slice(0, 8)
      .map((check) => {
        const status = asScalarString(check.status, "pass");
        const tone: "success" | "warning" | "danger" =
          status === "fail" ? "danger" : status === "warn" ? "warning" : "success";
        return {
          title: asScalarString(check.label ?? check.id, "Artifact check"),
          subtitle: status,
          detail: asScalarString(check.message),
          status,
          tone
        };
      });
    const failed = findings.filter((check) => check.status === "fail").length;
    const warned = findings.filter((check) => check.status === "warn").length;
    const path = typeof parsed.path === "string" ? parsed.path : undefined;
    return {
      kind: "checklist",
      role: "artifact_quality",
      title: "Artifact QA",
      subtitle: [
        typeof score === "number" ? `${score}/100` : undefined,
        failed > 0 ? `${failed} failed` : undefined,
        warned > 0 ? `${warned} warning${warned === 1 ? "" : "s"}` : undefined,
        path
      ]
        .filter((part): part is string => Boolean(part))
        .join(" · "),
      items: rows
    };
  } catch (error) {
    noteSuppressedError("event-bridge-tool-widgets.extractArtifactQualityWidget", error, "probe");
    return undefined;
  }
}
