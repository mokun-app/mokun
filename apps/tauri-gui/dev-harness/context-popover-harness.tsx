/**
 * Dev-only page for looking at the composer's context popover: vite dev serves
 * `/dev-harness/context-popover.html`; the production build only takes `index.html`, so this never
 * ships. Query: `theme=light|dark`, `state=full|critical|assumed|first|running`,
 * `usage=reported|estimated|incomplete`, `uiLocale=<tag>` (dev catalog preview). Invented data; compact is a stub.
 */

import { createRoot } from "react-dom/client";
import { readContextBreakdown } from "../src/domain/context-breakdown.js";
import { ComposerContextPopover } from "../src/features/chat/ComposerContextPopover.js";
import { contextMeterInput } from "../src/features/chat/ContextMeter.js";
import { paletteFor, radii, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const state = params.get("state") ?? "full";

document.documentElement.dataset.theme = mode;
const palette = paletteFor(mode);
document.body.style.cssText = `margin:0;padding:24px;background:${palette.windowBackground}`;

const breakdown = readContextBreakdown({
  totalTokens: 54_800,
  compactAtTokens: 102_400,
  parts: [
    {
      kind: "system",
      tokens: 4_100,
      items: [
        { key: "rules", tokens: 3_400 },
        { key: "project", tokens: 700 }
      ]
    },
    {
      kind: "tools",
      tokens: 19_600,
      items: [
        { key: "builtin", tokens: 15_200, count: 41 },
        { key: "mcp:notes", tokens: 3_100, count: 9 },
        { key: "mcp:calendar", tokens: 1_300, count: 4 }
      ]
    },
    {
      kind: "context",
      tokens: 6_400,
      items: [
        { key: "notices", tokens: 3_000 },
        { key: "skills", tokens: 1_600, count: 1 },
        { key: "sessionContext", tokens: 1_200 },
        { key: "memory", tokens: 600 }
      ]
    },
    {
      kind: "conversation",
      tokens: 8_900,
      items: [
        { key: "assistant", tokens: 3_400 },
        { key: "reasoning", tokens: 2_700 },
        { key: "user", tokens: 1_900, count: 6 },
        { key: "toolCalls", tokens: 900, count: 32 }
      ]
    },
    {
      kind: "toolResults",
      tokens: 12_800,
      items: [
        { key: "tool:read_file", tokens: 6_100, count: 14 },
        { key: "tool:shell", tokens: 3_900, count: 9 },
        { key: "otherTools", tokens: 2_800, count: 3 }
      ]
    },
    { kind: "attachments", tokens: 3_000, items: [{ key: "images", tokens: 3_000, count: 2 }] }
  ]
});

const usage = params.get("usage");
const usageLedger = {
  thisSubmit: { costUsd: 0.0421, costEstimated: usage === "estimated" },
  session:
    usage === "incomplete"
      ? { incomplete: true, incompleteReason: "Turn 4 has no provider usage", eventCount: 7 }
      : {
          incomplete: false,
          promptTokens: 134_016,
          completionTokens: 1_659,
          costUsd: 0.31,
          costEstimated: usage === "estimated",
          eventCount: 7
        }
};

const used = state === "critical" ? 118_000 : state === "first" ? 0 : 54_800;
const meter = contextMeterInput({
  contextTokens: used,
  maxContextTokens: 128_000,
  contextWindowAssumed: state === "assumed",
  contextUsageLevel: state === "critical" ? "critical" : "normal"
});

createRoot(document.getElementById("root") as HTMLElement).render(
  <div
    role="dialog"
    style={{
      width: 368,
      boxSizing: "border-box",
      padding: 12,
      borderRadius: radii.bubble,
      background: palette.panelBackground,
      border: `1px solid ${palette.borderSoft}`,
      boxShadow: "var(--mokun-elevation-popover)"
    }}
  >
    <ComposerContextPopover
      mode={mode}
      meter={meter}
      contextBreakdown={
        state === "first" ? null : state === "critical" ? scaled(breakdown) : breakdown
      }
      generating={state === "running"}
      onCompact={() => undefined}
      cacheHitRatio={0.99}
      taskBudget={{ totalTokens: 98_000 }}
      usageLedger={usageLedger}
    />
  </div>
);

/** The critical fixture: the same parts at 118K of the 128K window. */
function scaled(
  source: ReturnType<typeof readContextBreakdown>
): ReturnType<typeof readContextBreakdown> {
  if (!source) return source;
  const factor = 118_000 / source.totalTokens;
  return {
    ...source,
    totalTokens: 118_000,
    compactAtTokens: 102_400,
    parts: source.parts.map((part) => ({
      ...part,
      tokens: Math.round(part.tokens * factor),
      items: part.items.map((item) => ({ ...item, tokens: Math.round(item.tokens * factor) }))
    }))
  };
}
