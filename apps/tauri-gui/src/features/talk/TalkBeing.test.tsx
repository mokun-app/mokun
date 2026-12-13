// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TALK_BEING_PHASES, normalizeTalkLevel, talkBeingPose } from "../../domain/talk-being.js";
import { TalkBeing } from "./TalkBeing.js";

const LABELS = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
  interrupted: "Interrupted"
} as const;

describe("TalkBeing", () => {
  it.each(TALK_BEING_PHASES)("renders the %s phase as one labelled image", (phase) => {
    const { container } = render(<TalkBeing phase={phase} />);
    const being = screen.getByRole("img", { name: LABELS[phase] });
    expect(being.getAttribute("data-phase")).toBe(phase);
    expect(container.querySelectorAll(".cx-being-eye")).toHaveLength(2);
    expect(container.querySelectorAll(".cx-being-bubble")).toHaveLength(
      phase === "thinking" ? 3 : 0
    );
    expect(container.querySelectorAll(".cx-being-ring")).toHaveLength(
      phase === "listening" || phase === "interrupted" ? 2 : 0
    );
  });

  it("takes its size from the prop", () => {
    render(<TalkBeing phase="listening" size={180} />);
    expect(screen.getByRole("img").style.getPropertyValue("--tb-size")).toBe("180px");
  });

  it("follows the audio level only while speaking and clamps it", () => {
    const { rerender } = render(<TalkBeing phase="speaking" level={1.7} />);
    const being = screen.getByRole("img");
    expect(being.getAttribute("data-level")).toBe("live");
    expect(being.style.getPropertyValue("--tb-level")).toBe("1");
    rerender(<TalkBeing phase="speaking" />);
    expect(screen.getByRole("img").getAttribute("data-level")).toBeNull();
    rerender(<TalkBeing phase="listening" level={0.5} />);
    expect(screen.getByRole("img").getAttribute("data-level")).toBeNull();
  });

  it("shrinks when interrupted and widens the eyes", () => {
    expect(talkBeingPose("interrupted").scale).toBe(0.86);
    expect(talkBeingPose("interrupted").eyeHeight).toBeGreaterThan(
      talkBeingPose("listening").eyeHeight
    );
    expect(talkBeingPose("thinking").eyeHeight).toBeLessThan(talkBeingPose("listening").eyeHeight);
  });

  it("ignores a level that is not a number", () => {
    expect(normalizeTalkLevel(Number.NaN)).toBeUndefined();
    expect(normalizeTalkLevel(-2)).toBe(0);
  });
});
