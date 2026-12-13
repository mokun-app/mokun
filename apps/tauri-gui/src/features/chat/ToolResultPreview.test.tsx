// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { readChatMessage } from "../../domain/presentation.js";
import { ToolResultPreview } from "./ToolResultPreview.js";

function message(
  overrides: Record<string, unknown>
): NonNullable<ReturnType<typeof readChatMessage>> {
  const parsed = readChatMessage({ id: "m1", order: 1, role: "tool", text: "", ...overrides });
  if (!parsed) throw new Error("fixture did not parse");
  return parsed;
}

describe("ToolResultPreview", () => {
  it("renders a structured diff and never the message text", () => {
    render(
      <ToolResultPreview
        mode="light"
        message={message({
          text: "raw output",
          presentation: {
            kind: "tool",
            phase: "completed",
            title: "Edited",
            summary: "Edited a.ts",
            icon: "write",
            diff: "@@ -1 +1 @@\n+new\n-old"
          }
        })}
      />
    );
    expect(screen.getByLabelText("Diff")).toBeDefined();
    expect(screen.getByText("new")).toBeDefined();
    expect(screen.getByText("old")).toBeDefined();
    expect(screen.queryByText("raw output")).toBeNull();
  });

  it("renders nothing when there is no preview content", () => {
    const { container } = render(
      <ToolResultPreview mode="light" message={message({ text: "" })} />
    );
    expect(container.firstChild).toBeNull();
  });
});
