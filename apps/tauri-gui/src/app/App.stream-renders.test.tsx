// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { FakeTransport } from "../test/fake-runtime.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";
import { AppRoot } from "./App.js";

const renders = vi.hoisted(() => ({ rootDraws: 0, rowDraws: 0 }));

// `appView` runs once per root render; a session row calls `sessionDateLabel`
// once per render (the label is drawn in the row body).
vi.mock("./app-view.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./app-view.js")>();
  return {
    ...actual,
    appView: (...args: Parameters<typeof actual.appView>) => {
      renders.rootDraws += 1;
      return actual.appView(...args);
    }
  };
});
vi.mock("../features/sessions/session-date-label.js", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../features/sessions/session-date-label.js")>();
  return {
    ...actual,
    sessionDateLabel: (...args: Parameters<typeof actual.sessionDateLabel>) => {
      renders.rowDraws += 1;
      return actual.sessionDateLabel(...args);
    }
  };
});

const catalog = [
  { id: "s1", title: "First", updatedAt: 2 },
  { id: "s2", title: "Second", updatedAt: 1 },
  { id: "s3", title: "Third", updatedAt: 0 }
];

function transportWithCatalog(): FakeTransport {
  const transport = new FakeTransport("stream-conn");
  transport.respondOk("listSessions", () => ({ sessions: catalog }));
  transport.respondOk("getPendingMcpProjectServers", () => ({ pending: [] }));
  return transport;
}

describe("app root while a turn streams", () => {
  it("re-renders neither the root nor the session rows for token patches", async () => {
    const transport = transportWithCatalog();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        generating: true,
        streamingText: "",
        tokensPerSecond: 10
      });
    });
    await screen.findByRole("button", { name: /^Third,/ });
    // Let the connect-time refreshes (catalog, projects, settings) settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const rootBefore = renders.rootDraws;
    const rowsBefore = renders.rowDraws;
    // The counters are live: the rows did draw while the list loaded.
    expect(rowsBefore).toBeGreaterThan(0);

    for (let token = 0; token < 20; token += 1) {
      act(() => {
        transport.emit("statePatch", {
          streamingTextAppend: "tok ",
          tokensPerSecond: 10 + token,
          completionTokens: token
        });
      });
    }

    // The transcript still receives the stream …
    await waitFor(() => expect(document.body.textContent).toContain("tok tok tok"));
    // … while the shell (root, sidebar rows) did not draw for it.
    expect(renders.rootDraws - rootBefore).toBe(0);
    expect(renders.rowDraws - rowsBefore).toBe(0);
  });

  it("still re-renders the shell when a shell-visible fact changes", async () => {
    const transport = transportWithCatalog();
    render(<AppRoot transport={transport} workspaceRoot="/tmp/mokun-ws" workspaceName="demo" />);
    await waitFor(() => expect(transport.methodsCalled("listSessions")).toHaveLength(1));
    act(() => {
      transport.emit("state", {
        ...emptySessionSnapshot("s1"),
        generating: true,
        streamingText: ""
      });
    });
    await screen.findByRole("button", { name: /^Third,/ });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const rootBefore = renders.rootDraws;
    act(() => {
      transport.emit("statePatch", { generating: false });
    });
    await waitFor(() => expect(renders.rootDraws).toBeGreaterThan(rootBefore));
  });
});
