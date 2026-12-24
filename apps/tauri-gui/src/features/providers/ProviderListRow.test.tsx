// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ProviderListRow, type ProviderListRowProps } from "./ProviderListRow.js";

function row(overrides: Partial<ProviderListRowProps>): HTMLElement {
  render(
    <ProviderListRow
      mode="light"
      id="openrouter"
      name="OpenRouter"
      line={null}
      index={0}
      total={1}
      selected={false}
      listFocused={false}
      count={5}
      onSelect={() => {}}
      {...overrides}
    />
  );
  return screen.getByRole("option");
}

describe("ProviderListRow", () => {
  it("shows the model count at the end of the row", () => {
    expect(row({}).lastElementChild?.textContent).toBe("5");
  });

  it("puts what the user has to do under the name, in place of the count", () => {
    const option = row({ line: { text: "Sign-in expired", tone: "danger", dot: true } });
    expect(screen.getByText("OpenRouter").parentElement?.textContent).toBe(
      "OpenRouterSign-in expired"
    );
    expect(option.textContent).not.toContain("5");
  });

  it("keeps Offline at the end of the row", () => {
    const option = row({ line: { text: "Offline", tone: "danger", dot: true }, offline: true });
    expect(option.lastElementChild?.textContent).toBe("Offline");
    expect(screen.getByText("OpenRouter").parentElement?.textContent).toBe("OpenRouter");
  });
});
