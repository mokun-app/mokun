// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AgentStartedCard, AgentStartedRow } from "./AgentStartedCard.js";

describe("AgentStartedCard", () => {
  it("says which agent is starting", () => {
    render(<AgentStartedCard mode="light" title="Morning overview" />);
    expect(screen.getByRole("status").textContent).toContain("Starting Morning overview…");
  });
});

describe("AgentStartedRow", () => {
  it("shows the runtime's notice text and opens the run chat", async () => {
    const onOpen = vi.fn().mockResolvedValue(null);
    render(
      <AgentStartedRow mode="light" text="Started agent “Morning overview”" onOpen={onOpen} />
    );
    expect(screen.getByText("Started agent “Morning overview”")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows why the chat could not be opened", async () => {
    render(
      <AgentStartedRow
        mode="dark"
        text="Started agent “Morning overview”"
        onOpen={() => Promise.resolve("The chat could not be opened.")}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The chat could not be opened."
    );
  });
});
