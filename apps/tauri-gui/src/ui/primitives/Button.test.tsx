// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button } from "./Button.js";

describe("Button", () => {
  it("defaults to a non-submit button and forwards handlers", () => {
    const onClick = vi.fn();
    render(
      <Button mode="light" onClick={onClick}>
        Save
      </Button>
    );
    const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(button.type).toBe("button");
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("honors type=submit", () => {
    render(
      <Button mode="light" type="submit">
        Create
      </Button>
    );
    expect((screen.getByRole("button", { name: "Create" }) as HTMLButtonElement).type).toBe(
      "submit"
    );
  });

  it("maps variants onto the Swift button-style state plane", () => {
    render(
      <>
        <Button mode="dark" variant="primary">
          Primary
        </Button>
        <Button mode="dark" variant="secondary">
          Chrome
        </Button>
        <Button mode="dark" variant="danger">
          Remove
        </Button>
      </>
    );
    const primary = screen.getByRole("button", { name: "Primary" });
    // MokunPrimaryButtonStyle: the onAccent label (dark ink on the dark accent).
    expect(primary.className).toContain("cx-btn-primary");
    expect(primary.style.color).toBe("rgb(43, 20, 4)");
    expect(primary.style.background).toContain("linear-gradient(180deg, rgb(255, 182, 127)");
    expect(screen.getByRole("button", { name: "Chrome" }).className).toContain("cx-btn-secondary");
    expect(screen.getByRole("button", { name: "Remove" }).className).toContain(
      "cx-btn-danger-icon"
    );
  });

  it("sizes a danger icon button like MokunDangerIconButtonStyle: 28 px on the row radius", () => {
    render(
      <Button mode="light" variant="danger" iconOnly aria-label="Delete">
        x
      </Button>
    );
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.style.width).toBe("28px");
    expect(button.style.minHeight).toBe("28px");
    expect(button.style.borderRadius).toBe("8px");
  });

  it("keeps caller classes beside the state class", () => {
    render(
      <Button mode="light" variant="secondary" className="extra">
        Keep
      </Button>
    );
    expect(screen.getByRole("button", { name: "Keep" }).className).toBe("cx-btn-secondary extra");
  });
});
