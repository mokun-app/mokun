// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OpenWorkCard, openWorkChipTone } from "./OpenWorkCard.js";

describe("OpenWorkCard", () => {
  it("draws the localized words of each item with its status chip", () => {
    render(
      <OpenWorkCard
        mode="light"
        card={{
          heading: "Nach dieser Antwort noch offen",
          items: [
            { status: "in_progress", statusLabel: "in Arbeit", text: "HUD anbinden" },
            { status: "unverified", statusLabel: "nicht geprüft", text: "Prüfe das Projekt" }
          ],
          more: "…und 2 weitere"
        }}
      />
    );
    expect(screen.getByLabelText("Nach dieser Antwort noch offen")).toBeTruthy();
    expect(screen.getByText("nicht geprüft")).toBeTruthy();
    expect(screen.getByText("Prüfe das Projekt")).toBeTruthy();
    expect(screen.getByText("…und 2 weitere")).toBeTruthy();
    expect(screen.queryByText(/\[|unverified/)).toBeNull();
  });

  it("tones work in flight apricot and an unchecked part as attention", () => {
    expect(openWorkChipTone("in_progress")).toBe("accent");
    expect(openWorkChipTone("unverified")).toBe("warning");
    expect(openWorkChipTone("pending")).toBe("neutral");
  });
});
