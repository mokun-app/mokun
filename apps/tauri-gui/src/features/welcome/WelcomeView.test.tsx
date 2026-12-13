// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { WelcomeView, type WelcomeViewProps } from "./WelcomeView.js";

function renderWelcome(props: Partial<WelcomeViewProps> = {}): void {
  render(
    <WelcomeView
      mode="light"
      onOpenCode={() => {}}
      onOpenChat={() => {}}
      onOpenDesign={() => {}}
      onOpenRecent={() => {}}
      onRemoveRecent={() => {}}
      {...props}
    />
  );
}

describe("WelcomeView", () => {
  it("offers Code, Chat and Design as equal spaces", () => {
    const onOpenCode = vi.fn();
    const onOpenChat = vi.fn();
    const onOpenDesign = vi.fn();
    renderWelcome({ onOpenCode, onOpenChat, onOpenDesign });
    screen.getByRole("button", { name: /^Code:/ }).click();
    screen.getByRole("button", { name: /^Chat:/ }).click();
    screen.getByRole("button", { name: /^Design:/ }).click();
    expect(onOpenCode).toHaveBeenCalledTimes(1);
    expect(onOpenChat).toHaveBeenCalledTimes(1);
    expect(onOpenDesign).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Recent")).toBeDefined();
  });

  it("marks the space used last, and only that one", () => {
    renderWelcome({ lastSurface: "design" });
    expect(screen.getByRole("button", { name: /^Design:.*last used$/ })).toBeDefined();
    expect(screen.getAllByText("Last used")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /^Code:/ }).getAttribute("aria-label")).not.toContain(
      "last used"
    );
  });

  it("reflects busy and error states", () => {
    renderWelcome({ mode: "dark", busy: "design", error: "chat storage unavailable" });
    const button = screen.getByRole("button", { name: /^Design:/ }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect((screen.getByRole("button", { name: /^Code:/ }) as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(screen.getByText("Opening…")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("chat storage unavailable");
  });

  it("opens and removes recent folders", () => {
    const onOpenRecent = vi.fn();
    const onRemoveRecent = vi.fn();
    const space = {
      id: "recent-1",
      name: "Raytracer",
      path: "/work/Raytracer",
      lastOpened: Date.now()
    };
    renderWelcome({ recentSpaces: [space], onOpenRecent, onRemoveRecent });
    screen.getByRole("button", { name: "Open Raytracer" }).click();
    expect(onOpenRecent).toHaveBeenCalledWith(space);

    fireEvent.contextMenu(screen.getByRole("button", { name: "Open Raytracer" }));
    screen.getByRole("menuitem").click();
    expect(onRemoveRecent).toHaveBeenCalledWith(space);
  });

  it("shows chat and design projects by kind, without the folder-only remove menu", () => {
    const onOpenRecent = vi.fn();
    const now = Date.now();
    const chat = {
      id: "project:trip",
      name: "Trip",
      path: "/p/trip",
      lastOpened: now,
      kind: "chat" as const,
      projectId: "trip"
    };
    const design = { ...chat, id: "project:site", name: "Site", kind: "design" as const };
    renderWelcome({ recentSpaces: [chat, design], onOpenRecent });
    const chatRow = screen.getByRole("button", { name: "Open Trip, Chat" });
    expect(within(chatRow).getByText("Chat")).toBeDefined();
    expect(screen.queryByText("/p/trip")).toBeNull();
    screen.getByRole("button", { name: "Open Site, Design" }).click();
    expect(onOpenRecent).toHaveBeenCalledWith(design);
    fireEvent.contextMenu(chatRow);
    expect(screen.queryByRole("menuitem")).toBeNull();
  });
});
