// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";
import { FakeTransport } from "../test/fake-runtime.js";
import { AppRoot } from "./App.js";

function transport(): FakeTransport {
  const fake = new FakeTransport("chrome-conn");
  fake.respondOk("listSessions", () => ({ sessions: [] }));
  return fake;
}

describe("app window chrome", () => {
  it("routes the Windows in-window menu through the shared command plane", async () => {
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
    const fake = transport();
    render(
      <AppRoot
        transport={fake}
        workspaceRoot="/tmp/mokun-ws"
        workspaceName="demo"
        platformOverride="windows"
      />
    );
    await waitFor(() => expect(fake.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("button", { name: "Application menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Settings…/ }));
    expect(await screen.findByRole("button", { name: "Settings" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe(
      "page"
    );
  });

  it("toggles the inspector from the titlebar and the Ctrl+Alt+I hotkey", async () => {
    Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
    const fake = transport();
    render(<AppRoot transport={fake} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(fake.methodsCalled("listSessions")).toHaveLength(1));
    act(() => fake.emit("state", emptySessionSnapshot("s1")));
    expect(await screen.findByRole("complementary", { name: "Inspector" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Hide inspector" }));
    expect(screen.queryByRole("complementary", { name: "Inspector" })).toBeNull();
    fireEvent.keyDown(document, { key: "i", code: "KeyI", ctrlKey: true, altKey: true });
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeDefined();
  });
});
