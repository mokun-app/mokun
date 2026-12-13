// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComposerModelThinkingPicker } from "./ComposerModelThinkingPicker.js";
import {
  ComposerProfileProvider,
  composerProfileControls,
  profiledSurfaceControls
} from "./composer-profile.js";

const MODEL = "/Volumes/models/Qwen3.6-35B-A3B-Q8_0.gguf";

describe("composer profile", () => {
  it("keeps the full composer by default and slims it inside a design", () => {
    const controls = { workingFolder: true, skillsAndMcp: true, thinking: true };
    expect(profiledSurfaceControls(controls, "default")).toEqual(controls);
    expect(profiledSurfaceControls(controls, "design")).toEqual({
      workingFolder: false,
      skillsAndMcp: false,
      thinking: false
    });
    const design = composerProfileControls("design");
    expect(design).toMatchObject({
      addEntry: "attach",
      approvalMode: false,
      sessionMeter: true,
      dictation: false,
      placeholder: "Describe a change…"
    });
  });

  it("names the model by its display name inside a design, its file stem elsewhere", () => {
    const { unmount } = render(<ComposerModelThinkingPicker mode="light" activeModel={MODEL} />);
    expect(screen.getByRole("button", { name: "Model and thinking" }).textContent).toContain(
      "Q8_0"
    );
    unmount();
    render(
      <ComposerProfileProvider profile="design">
        <ComposerModelThinkingPicker mode="light" activeModel={MODEL} />
      </ComposerProfileProvider>
    );
    expect(screen.getByRole("button", { name: "Model and thinking" }).textContent).toContain(
      "Qwen3.6-35B-A3B"
    );
    expect(screen.getByRole("button", { name: "Model and thinking" }).textContent).not.toContain(
      "gguf"
    );
  });
});
