// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { AppRoot } from "./AppRoot.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";

afterEach(cleanup);

function transportWithSharedSpace(): FakeTransport {
  const fake = new FakeTransport("app-resource-pages");
  fake.respondOk("listSessions", () => ({ sessions: [] }));
  fake.respondOk("listProjects", () => ({
    projects: [
      { id: "default-chat", name: "Chats", workspaceRoot: "/tmp/chats", isSharedChatSpace: true }
    ],
    designFolders: []
  }));
  fake.respondOk("getSettings", () => ({ skillsEnabled: true, mcpEnabled: true }));
  fake.respondOk("listSkills", () => ({
    skills: [{ id: "review", name: "Review", description: "Reviews diffs" }]
  }));
  fake.respondOk("listMcpServers", () => ({ servers: [] }));
  return fake;
}

/** Mounts the app on `tab` with a session open, and returns the transport. */
async function mount(tab: "Chat" | "Code"): Promise<FakeTransport> {
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
  const transport = transportWithSharedSpace();
  render(
    <AppRoot
      transport={transport}
      workspaceRoot={tab === "Chat" ? "/tmp/chats" : "/tmp/mokun-project"}
      workspaceName="Atlas"
    />
  );
  await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
  fireEvent.click(await screen.findByRole("radio", { name: new RegExp(`^${tab}`) }));
  act(() => transport.emit("state", emptySessionSnapshot("s1")));
  return transport;
}

/** The `scope` the runtime was asked for, per call of `method`. */
function scopesOf(transport: FakeTransport, method: string): unknown[] {
  return transport
    .methodsCalled(method)
    .map((call) => (call.params as { scope?: unknown } | undefined)?.scope);
}

describe("the Skills and Connectors pages", () => {
  it("show Skills in the chat column's place, speaking for every chat", async () => {
    const transport = await mount("Chat");
    fireEvent.click(await screen.findByRole("button", { name: "Skills & Plugins" }));
    expect(await screen.findByRole("heading", { name: "Skills & Plugins" })).toBeTruthy();
    expect(await screen.findByRole("switch", { name: "Use skills" })).toBeTruthy();
    expect(screen.queryByText("Use skills in this project")).toBeNull();
    expect(await screen.findByText("Review")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull();
    expect(scopesOf(transport, "listSkills")).toContain("global");
    expect(scopesOf(transport, "getSettings")).toContain("global");
  });

  it("show Connectors with the ready-made ones before the user's own", async () => {
    const transport = await mount("Chat");
    fireEvent.click(await screen.findByRole("button", { name: "Connectors" }));
    expect(await screen.findByRole("heading", { name: "Connectors" })).toBeTruthy();
    expect(await screen.findByRole("switch", { name: "Use connectors" })).toBeTruthy();
    expect(screen.queryByText("Use connectors in this project")).toBeNull();
    await waitFor(() => expect(screen.getByText("No custom connectors yet")).toBeTruthy());
    expect(scopesOf(transport, "listMcpServers")).toContain("global");
  });

  it("answer the same on the Code tab: the rows and the app's pages are there too", async () => {
    const transport = await mount("Code");
    expect(screen.queryByRole("button", { name: "Library" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Skills & Plugins" }));
    expect(await screen.findByRole("switch", { name: "Use skills" })).toBeTruthy();
    expect((await screen.findAllByText("Review")).length).toBeGreaterThan(0);
    expect(scopesOf(transport, "listSkills")).toContain("global");
  });

  it("are no longer pages of the Settings window", async () => {
    await mount("Chat");
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(within(dialog).queryByRole("button", { name: "Skills & Plugins" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Connectors" })).toBeNull();
  });
});
