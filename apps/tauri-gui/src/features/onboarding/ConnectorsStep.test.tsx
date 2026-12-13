// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { McpActions, McpServerEntry } from "../mcp/mcp-model.js";
import { ConnectorsStep } from "./ConnectorsStep.js";
import type { OnboardingDeps } from "./onboarding-deps.js";

afterEach(cleanup);

const serverJson = JSON.stringify({
  mcpServers: { "notes-server": { command: "node", args: ["/opt/notes/server.js"] } }
});

function fakeMcp(): { mcp: McpActions; servers: McpServerEntry[] } {
  const servers: McpServerEntry[] = [];
  const mcp = {
    list: vi.fn(async () => [...servers]),
    connectors: vi.fn(async () => []),
    addJson: vi.fn(async () => {
      servers.push({ name: "notes-server", transport: "stdio", enabled: true, bundled: false });
      return true;
    })
  } as unknown as McpActions;
  return { mcp, servers };
}

describe("ConnectorsStep's Something else?", () => {
  it("adds a server from its config for all chats without leaving the step", async () => {
    const { mcp } = fakeMcp();
    const onConnected = vi.fn();
    render(
      <ConnectorsStep
        mode="light"
        deps={{ mcp } as unknown as OnboardingDeps}
        onConnected={onConnected}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Add custom connector" }));
    fireEvent.change(screen.getByLabelText("Add connector JSON"), {
      target: { value: serverJson }
    });
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));

    await waitFor(() => expect(screen.queryByLabelText("Add connector JSON")).toBeNull());
    expect(mcp.addJson).toHaveBeenCalledWith(serverJson, "global");
    expect(onConnected).toHaveBeenLastCalledWith(["notes-server"]);
    expect(screen.queryByRole("switch", { name: "Save for all chats" })).toBeNull();
  });

  it("keeps the panel open with the reason when the config is not valid", async () => {
    const { mcp } = fakeMcp();
    render(
      <ConnectorsStep
        mode="light"
        deps={{ mcp } as unknown as OnboardingDeps}
        onConnected={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Add custom connector" }));
    fireEvent.change(screen.getByLabelText("Add connector JSON"), { target: { value: "{" } });
    fireEvent.click(screen.getByRole("button", { name: "Add connector" }));

    expect(await screen.findByText(/JSON/)).toBeTruthy();
    expect(mcp.addJson).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Add connector JSON")).toBeNull();
  });
});
