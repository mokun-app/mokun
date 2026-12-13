// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SurfaceModeSwitcher } from "./SurfaceModeSwitcher.js";

describe("SurfaceModeSwitcher", () => {
  it("exposes one selected radio and dispatches the requested mode", () => {
    const onSelect = vi.fn();
    render(<SurfaceModeSwitcher mode="light" selected="code" onSelect={onSelect} />);

    expect(screen.getByRole("radio", { name: "Code" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Chat" }).getAttribute("aria-checked")).toBe("false");

    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    expect(onSelect).toHaveBeenCalledWith("chat");
  });

  it("uses the compact Swift geometry and mode glyphs", () => {
    render(<SurfaceModeSwitcher mode="dark" selected="chat" onSelect={() => {}} />);

    const group = screen.getByRole("radiogroup", { name: "Surface" });
    const code = screen.getByRole("radio", { name: "Code" });
    expect(group.style.gap).toBe("4px");
    expect(group.style.padding).toBe("4px");
    expect(code.style.height).toBe("28px");
    expect(code.querySelector("[data-phosphor='code']")).not.toBeNull();
    expect(
      screen.getByRole("radio", { name: "Chat" }).querySelector("[data-phosphor='chats']")
    ).not.toBeNull();
  });

  it("offers the Design tab with its own glyph", () => {
    const onSelect = vi.fn();
    render(<SurfaceModeSwitcher mode="light" selected="design" onSelect={onSelect} />);
    const design = screen.getByRole("radio", { name: "Design" });
    expect(design.getAttribute("aria-checked")).toBe("true");
    expect(design.querySelector("[data-phosphor='palette']")).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Code" }));
    expect(onSelect).toHaveBeenCalledWith("code");
  });

  it("moves between modes with the arrow keys and keeps one tab stop", () => {
    const onSelect = vi.fn();
    render(<SurfaceModeSwitcher mode="light" selected="chat" onSelect={onSelect} />);
    const chat = screen.getByRole("radio", { name: "Chat" });
    chat.focus();
    fireEvent.keyDown(chat, { key: "ArrowRight" });
    expect(onSelect).toHaveBeenCalledWith("design");
    expect(chat.tabIndex).toBe(0);
    expect(screen.getByRole("radio", { name: "Code" }).tabIndex).toBe(-1);
  });

  it("hides the labels but keeps the names when icon-only", () => {
    render(<SurfaceModeSwitcher mode="light" selected="chat" onSelect={() => {}} iconOnly />);
    const chat = screen.getByRole("radio", { name: "Chat" });
    expect(chat.textContent).not.toContain("Chat");
    expect(chat.title).not.toBe("");
  });
});
