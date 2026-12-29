// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignSelectCard } from "./DesignSelectCard.js";

const target = {
  anchor: {
    selector: "h1",
    label: "Heading · “Ride Vienna”",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  },
  text: "Ride Vienna",
  style: {}
};

const placement = {
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 },
  fitted: { left: 0, top: 0, width: 100, height: 100 }
};

function renderCard() {
  const onClose = vi.fn();
  render(
    <DesignSelectCard
      mode="light"
      selection={{ id: 1, target, element: {}, elements: [{}] }}
      placement={placement}
      comment={{ add: vi.fn(), askFiled: vi.fn(), error: null }}
      onClose={onClose}
    />
  );
  return { onClose };
}

describe("DesignSelectCard", () => {
  it("is the comment form alone, in a dialog named after the element", () => {
    renderCard();
    expect(screen.getByRole("dialog", { name: /Selected: Heading/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit yourself|Add to message/ })).toBeNull();
    expect(screen.getByLabelText("Comment text")).toBeDefined();
  });

  it("closes on Escape", () => {
    const { onClose } = renderCard();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
