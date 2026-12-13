// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { hasProviderIcon, ProviderIcon } from "./ProviderIcon.js";

describe("ProviderIcon", () => {
  it("knows which providers have a brand mark", () => {
    expect(hasProviderIcon("openai")).toBe(true);
    expect(hasProviderIcon("custom")).toBe(false);
  });

  it("renders color marks as images and monochrome marks as tinted masks", () => {
    const color = render(<ProviderIcon id="gemini" isActive accent="#bd7a2d" muted="#938374" />);
    expect(color.container.querySelector("img")?.getAttribute("src")).toBe(
      "/provider-icons/gemini.svg"
    );

    const mono = render(
      <ProviderIcon id="openai" isActive={false} accent="#bd7a2d" muted="#938374" />
    );
    const span = mono.container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(span.style.maskImage).toContain("/provider-icons/openai.svg");

    const opencode = render(
      <ProviderIcon id="opencodego" isActive accent="#bd7a2d" muted="#938374" />
    );
    const mask = opencode.container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(mask.style.maskImage).toContain("/provider-icons/opencodego.svg");
  });

  it("falls back to the tool glyph for unknown providers", () => {
    const { container } = render(<ProviderIcon id="custom" accent="#bd7a2d" muted="#938374" />);
    expect(container.querySelector("[data-icon]")?.getAttribute("data-icon")).toBe("tool");
  });
});
