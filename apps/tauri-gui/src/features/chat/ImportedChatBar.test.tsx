// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportedChatBar } from "./ImportedChatBar.js";

afterEach(cleanup);

describe("ImportedChatBar", () => {
  it("says the chat is read-only and continues it as a new chat", () => {
    const onContinue = vi.fn();
    render(<ImportedChatBar mode="light" chat={{ appName: "ChatGPT", onContinue }} />);
    expect(screen.getByText("Imported from ChatGPT · read-only")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue as new chat" }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
