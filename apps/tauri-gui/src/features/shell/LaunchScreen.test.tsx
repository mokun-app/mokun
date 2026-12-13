// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import { launchCopy, LaunchScreen, useFirstConnectPending } from "./LaunchScreen.js";

afterEach(cleanup);

/** What `App` draws: the launch screen while the first connect is pending, else the shell. */
function Host({ connection }: { connection: StoreConnectionStatus }) {
  return useFirstConnectPending(connection) ? (
    <LaunchScreen mode="light" surface="chat" />
  ) : (
    <main>shell</main>
  );
}

function cover(connection: StoreConnectionStatus) {
  return <Host connection={connection} />;
}

describe("launch screen", () => {
  it("shows until the first connection is ready, then stays away", () => {
    const { rerender } = render(cover("idle"));
    expect(screen.getByRole("status", { name: "Opening Chat" })).toBeDefined();
    rerender(cover("connecting"));
    expect(screen.getByText("Preparing saved chats, uploads, and files.")).toBeDefined();

    rerender(cover("ready"));
    expect(screen.queryByRole("status")).toBeNull();
    // A later drop is the shell's to report, not a new launch.
    rerender(cover("reconnecting"));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("gives way to the shell for a first connect that failed, so its Retry is reachable", () => {
    const { rerender } = render(cover("connecting"));
    rerender(cover("failed"));
    expect(screen.queryByRole("status")).toBeNull();
    // Retry starts a new attempt of the same launch: the launch screen comes back.
    rerender(cover("connecting"));
    expect(screen.getByRole("status", { name: "Opening Chat" })).toBeDefined();
  });

  it("names the project being opened in Code and the surface otherwise", () => {
    expect(launchCopy("code", "orbit-notes").title).toBe("Opening orbit-notes…");
    expect(launchCopy("design", undefined).title).toBe("Opening Design");
    expect(launchCopy("chat", "Chat Workspace").title).toBe("Opening Chat");
  });
});
