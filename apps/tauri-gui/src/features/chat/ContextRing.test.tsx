import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { paletteFor } from "../../ui/theme/tokens.js";
import { ContextRing, contextMeterInput } from "./ContextMeter.js";
import { ComposerContextPopover } from "./ComposerContextPopover.js";

function ringStroke(level: "normal" | "elevated" | "critical", used: number): string | null {
  const { container } = render(
    <ContextRing
      mode="light"
      meter={contextMeterInput({
        contextTokens: used,
        maxContextTokens: 100,
        contextUsageLevel: level
      })}
    />
  );
  return container.querySelector("circle")?.getAttribute("stroke") ?? null;
}

describe("context usage level rendering", () => {
  it("tints the ring by the runtime level, not by its own occupancy cut-off", () => {
    const { danger, inkMuted } = paletteFor("light");
    expect(ringStroke("critical", 10)).toBe(danger);
    expect(ringStroke("normal", 99)).toBe(inkMuted);
    expect(ringStroke("elevated", 99)).toBe(inkMuted);
  });

  it("paints the popover meter in the danger tint at the critical level only", () => {
    const fill = (level: "normal" | "critical") => {
      const { container, unmount } = render(
        <ComposerContextPopover
          mode="light"
          meter={contextMeterInput({
            contextTokens: 50,
            maxContextTokens: 100,
            contextUsageLevel: level
          })}
        />
      );
      const color = container.querySelector<HTMLElement>('[data-role="meter-fill"]')?.style
        .background;
      unmount();
      return color ?? "";
    };
    expect(fill("normal")).not.toBe(fill("critical"));
  });
});
