// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { resolveShellLayout } from "../../application/derived/shell-layout.js";
import { CompanionSplit } from "./CompanionSplit.js";

function split(windowWidth: number, companionFocus: "chat" | "companion" = "companion") {
  const layout = resolveShellLayout({
    windowWidth,
    inspectorMode: "auto",
    supportsInspector: true,
    companion: "canvas",
    companionFocus
  });
  render(
    <CompanionSplit
      companion={layout.companion}
      resizeLabel="Resize canvas"
      resize={{
        value: layout.companion.companionWidth,
        min: 420,
        max: layout.middleWidth - 380,
        onCommit: () => {}
      }}
      chat={<div>chat-pane</div>}
    >
      <div>canvas-pane</div>
    </CompanionSplit>
  );
  return layout;
}

describe("CompanionSplit", () => {
  it("sizes chat and companion from the resolver and offers the edge handle", () => {
    const layout = split(1600);
    expect(layout.companion.presentation).toBe("split");
    const chat = screen.getByText("chat-pane").parentElement as HTMLElement;
    const canvas = screen.getByText("canvas-pane").parentElement as HTMLElement;
    const root = chat.parentElement as HTMLElement;
    expect(root.style.getPropertyValue("--cx-companion-w")).toBe(
      `${layout.companion.companionWidth}px`
    );
    expect(canvas.style.width).toBe("var(--cx-companion-w)");
    // The chat takes what the companion leaves, so outer drags need no React render.
    expect(chat.style.width).toBe("");
    expect(chat.style.flexGrow).toBe("1");
    expect(screen.getByRole("separator", { name: "Resize canvas" })).toBeDefined();
  });

  it("shows exactly one pane when too narrow, keeping the other mounted", () => {
    split(700, "companion");
    const chat = screen.getByText("chat-pane").parentElement as HTMLElement;
    expect(chat.style.display).toBe("none");
    expect(chat.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("flips to the chat when the exclusive focus says so", () => {
    split(700, "chat");
    const canvas = screen.getByText("canvas-pane").parentElement as HTMLElement;
    expect(canvas.style.display).toBe("none");
    expect((screen.getByText("chat-pane").parentElement as HTMLElement).style.display).toBe("flex");
  });
});
