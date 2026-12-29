// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { INITIAL_APP_SHELL, type AppShellState } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import { showOwnDesignPage, useOpenInDesign } from "./use-open-in-design.js";

function setup(result: unknown, createResult: unknown = { success: true }) {
  const executeRaw = vi.fn(async (method: string) => ({
    kind: "ok" as const,
    result: method === "createDesignFolder" ? createResult : result
  }));
  let shell: AppShellState = { ...INITIAL_APP_SHELL, surface: "chat", designTab: false };
  const refreshProjects = vi.fn(async () => undefined);
  const { result: hook } = renderHook(() =>
    useOpenInDesign({
      chatStore: { executeRaw } as unknown as ChatStore,
      folders: undefined,
      refreshProjects,
      setShell: (next) => {
        shell = typeof next === "function" ? next(shell) : next;
      }
    })
  );
  return { port: hook.current, executeRaw, refreshProjects, shell: () => shell };
}

const CHAT_PAGE = { sessionId: "s1", ref: "artifacts/landing/index.html", pageName: "index.html" };
const WORKSPACE = { workspace: true as const, pageName: "repo" };

describe("useOpenInDesign", () => {
  it("opens the chat page as a design in the chosen project and brings the Design tab forward on it", async () => {
    const h = setup({ success: true, project: { id: "d7", name: "Landing" } });
    expect(await h.port.open(CHAT_PAGE, "f1", false)).toEqual({ kind: "opened" });
    expect(h.executeRaw).toHaveBeenCalledWith("openInDesign", {
      sessionId: "s1",
      ref: "artifacts/landing/index.html",
      folderId: "f1"
    });
    expect(h.refreshProjects).toHaveBeenCalled();
    expect(h.shell()).toMatchObject({ designTab: true, designProjectId: "d7" });
  });

  it("sends no folder for a loose design", async () => {
    const h = setup({ success: true, project: { id: "d7" } });
    await h.port.open({ ...CHAT_PAGE, ref: "artifacts/a.html" }, null, false);
    expect(h.executeRaw).toHaveBeenCalledWith("openInDesign", {
      sessionId: "s1",
      ref: "artifacts/a.html"
    });
  });

  it("asks the code runtime for a design of its workspace, with the page as the seed and the chosen project", async () => {
    const h = setup({ success: true, project: { id: "d9", name: "repo" } });
    expect(await h.port.open(WORKSPACE, null, false)).toEqual({ kind: "opened" });
    expect(h.executeRaw).toHaveBeenLastCalledWith("openRepoInDesign", {});
    await h.port.open(
      { ...WORKSPACE, seedPage: ".mokun/mockups/checkout/index.html" },
      "f1",
      false
    );
    expect(h.executeRaw).toHaveBeenLastCalledWith("openRepoInDesign", {
      seedPage: ".mokun/mockups/checkout/index.html",
      folderId: "f1"
    });
    expect(h.shell()).toMatchObject({ designTab: true, designProjectId: "d9" });
  });

  it("returns the runtime's reason and stays put on a refusal", async () => {
    const h = setup({ success: false, error: "That page is gone", code: "page_not_found" });
    expect(await h.port.open(CHAT_PAGE, null, false)).toEqual({
      kind: "refused",
      message: "That page is gone"
    });
    expect(h.refreshProjects).not.toHaveBeenCalled();
    expect(h.shell().designTab).toBe(false);
  });

  it("falls back to its own wording when the runtime gave none", async () => {
    const h = setup({ success: false });
    expect(await h.port.open(WORKSPACE, null, false)).toEqual({
      kind: "refused",
      message: "The project could not be opened in Design"
    });
    expect(await h.port.open({ ...WORKSPACE, seedPage: "a.html" }, null, false)).toEqual({
      kind: "refused",
      message: "The page could not be opened in Design"
    });
  });

  it("reports the design a first try found for the same source instead of opening it, and takes another on request", async () => {
    const h = setup({ success: true, existingDesignId: "d3", project: { id: "d3" } });
    expect(await h.port.open(CHAT_PAGE, null, false)).toEqual({
      kind: "existing",
      designId: "d3"
    });
    expect(h.shell().designTab).toBe(false);
    await h.port.open(CHAT_PAGE, null, true);
    expect(h.executeRaw).toHaveBeenLastCalledWith("openInDesign", {
      sessionId: "s1",
      ref: "artifacts/landing/index.html",
      duplicate: true
    });
    h.port.openExisting("d3");
    await vi.waitFor(() =>
      expect(h.shell()).toMatchObject({ designTab: true, designProjectId: "d3" })
    );
  });

  it("creates a project through the Design tab's command and returns its id after the list is re-read", async () => {
    const h = setup(
      { success: true },
      { success: true, folder: { id: "f7", name: "Spring", createdAt: 1, updatedAt: 1 } }
    );
    expect(await h.port.createFolder("Spring")).toEqual({ folderId: "f7" });
    expect(h.executeRaw).toHaveBeenCalledWith("createDesignFolder", { name: "Spring" });
    expect(h.refreshProjects).toHaveBeenCalledTimes(1);
  });

  it("hands the runtime's refusal of a create back to the panel", async () => {
    const h = setup({ success: true }, { success: false, error: "Name is taken" });
    expect(await h.port.createFolder("Spring")).toEqual({
      error: "The project could not be created: Name is taken"
    });
    expect(h.refreshProjects).not.toHaveBeenCalled();
  });
});

describe("showOwnDesignPage", () => {
  const page = (ref: string) => ({
    sessionId: "chat-1",
    ref,
    absolutePath: `/x/${ref}`,
    modifiedAt: 1
  });
  const units = [
    {
      sessionId: "chat-1",
      unit: "artifacts/shop",
      modifiedAt: 1,
      pages: [page("artifacts/shop/home.html"), page("artifacts/shop/cart.html")]
    }
  ];
  const target = { sessionId: "chat-1", ref: "artifacts/shop/cart.html", pageName: "cart.html" };
  const open = (designTab = true) => ({
    designTab,
    units,
    selectPage: vi.fn(),
    closeBoard: vi.fn()
  });

  it("shows a page of the open design instead of asking where it goes", () => {
    const at = open();
    expect(showOwnDesignPage(at, target)).toBe(true);
    expect(at.closeBoard).toHaveBeenCalled();
    expect(at.selectPage).toHaveBeenCalledWith(expect.stringContaining("cart.html"));
  });

  it("leaves any other page, and any page outside the Design tab, to the dialog", () => {
    expect(showOwnDesignPage(open(), { ...target, sessionId: "chat-2" })).toBe(false);
    expect(showOwnDesignPage(open(false), target)).toBe(false);
    expect(showOwnDesignPage(open(), { workspace: true, pageName: "shop" })).toBe(false);
  });
});
