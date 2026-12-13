// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { App } from "./App.js";
import { AppProviders } from "./AppProviders.js";

function transport(): { fake: FakeTransport; surfaces: string[] } {
  const fake = new FakeTransport("code-entry-conn");
  fake.respondOk("listSessions", () => ({ sessions: [] }));
  const surfaces: string[] = [];
  const connect = fake.connect.bind(fake);
  fake.connect = (root, surface, ...rest) => {
    surfaces.push(surface);
    return connect(root, surface, ...rest);
  };
  return { fake, surfaces };
}

function renderOnChatSpace(onEnterCode: () => Promise<boolean>) {
  Object.defineProperty(window, "innerWidth", { value: 1400, configurable: true });
  const { fake, surfaces } = transport();
  render(
    <AppProviders transport={fake}>
      <App
        workspaceRoot="/tmp/mokun-chat-space"
        workspaceName="Chat"
        codeReady={false}
        onEnterCode={onEnterCode}
      />
    </AppProviders>
  );
  return { surfaces, fake };
}

describe("Code tab on a window that holds the Chat Workspace", () => {
  it("asks for Code's own folder first and opens the tab only once it is there", async () => {
    let resolve: (ready: boolean) => void = () => {};
    const enter = vi.fn(() => new Promise<boolean>((done) => (resolve = done)));
    const { surfaces, fake } = renderOnChatSpace(enter);
    await waitFor(() => expect(fake.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    await waitFor(() => expect(surfaces).toEqual(["code", "chat"]));

    fireEvent.click(screen.getByRole("radio", { name: "Code" }));
    expect(enter).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: "Chat" }).getAttribute("aria-checked")).toBe("true");
    expect(surfaces).toEqual(["code", "chat"]);

    resolve(true);
    await waitFor(() => expect(surfaces).toEqual(["code", "chat", "code"]));
    expect(screen.getByRole("radio", { name: "Code" }).getAttribute("aria-checked")).toBe("true");
  });

  it("stays on Chat when no folder was chosen", async () => {
    const { surfaces, fake } = renderOnChatSpace(async () => false);
    await waitFor(() => expect(fake.methodsCalled("listSessions")).toHaveLength(1));
    fireEvent.click(screen.getByRole("radio", { name: "Chat" }));
    await waitFor(() => expect(surfaces).toEqual(["code", "chat"]));
    fireEvent.click(screen.getByRole("radio", { name: "Code" }));
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.getByRole("radio", { name: "Chat" }).getAttribute("aria-checked")).toBe("true");
    expect(surfaces).toEqual(["code", "chat"]);
  });
});
