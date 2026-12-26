import { describe, expect, it } from "vitest";

import { SkillActivations } from "./skill-activations.js";

describe("SkillActivations", () => {
  it("restores explicit and structural skills that are still usable", () => {
    const activations = new SkillActivations();
    activations.activate("loaded");
    activations.activate("gone");
    activations.setStructural(["design"], ["deck"]);

    activations.restore((id) => id !== "gone");

    expect(["loaded", "gone", "design"].map((id) => activations.isActive(id))).toEqual([
      true,
      false,
      true
    ]);
    expect(activations.isAdmissible("deck")).toBe(true);
  });

  it("keeps the structural facts across a clear", () => {
    const activations = new SkillActivations();
    activations.activate("loaded");
    activations.open("opened");
    activations.setStructural(["design"], []);

    activations.clear();

    expect(activations.hasActive()).toBe(false);
    expect(activations.isOpened("opened")).toBe(false);
    activations.restore(() => true);
    expect(activations.isActive("loaded")).toBe(false);
    expect(activations.isActive("design")).toBe(true);
  });
});
