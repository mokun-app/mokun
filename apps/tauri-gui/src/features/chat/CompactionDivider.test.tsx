// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readChatMessage } from "../../domain/presentation.js";
import { MessageRows } from "./MessageRows.js";

function row(compaction: Record<string, unknown>, text: string) {
  return {
    id: "m-cp",
    order: 7,
    role: "system",
    text,
    createdAt: 1,
    noticeKind: "context_compacted",
    noticeArgs: { status: compaction.status },
    compaction
  };
}

describe("CompactionDivider", () => {
  it("opens a completed checkpoint to the summary the model continued from", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          row(
            { status: "completed", trigger: "auto", summary: "## Goal\n\nShip the parser" },
            "Context compacted"
          )
        ]}
      />
    );
    expect(screen.queryByText(/Ship the parser/)).toBeNull();
    const toggle = screen.getByRole("button", { name: "Context compacted" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/Ship the parser/)).toBeTruthy();
  });

  it("opens a digest to a section grid with clamped, selectable items and code chips", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          row(
            {
              status: "completed",
              trigger: "auto",
              summary: "raw summary",
              digest: [
                { heading: "Goal", items: ["Ship the parser"] },
                { heading: "", items: ["src/a.ts", "src/b.ts"], code: true }
              ]
            },
            "Context compacted · 38 messages"
          )
        ]}
      />
    );
    const toggle = screen.getByRole("button", { name: "Context compacted · 38 messages" });
    fireEvent.click(toggle);
    const card = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(card).not.toBeNull();
    expect(screen.queryByText("raw summary")).toBeNull();
    expect(screen.getByText("Goal")).toBeTruthy();
    expect(screen.getByText("Ship the parser").getAttribute("title")).toBe("Ship the parser");
    expect(screen.getByText("src/a.ts").tagName).toBe("CODE");
  });

  it("falls back to the raw summary when the runtime sent no digest", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          row(
            { status: "completed", trigger: "auto", summary: "## Goal\n\nShip" },
            "Context compacted"
          )
        ]}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Context compacted" }));
    expect(document.querySelector("[data-compaction-summary]")?.textContent).toBe(
      "## Goal\n\nShip"
    );
  });

  it("shows a running compaction as a status line without a disclosure", () => {
    render(
      <MessageRows
        mode="light"
        messages={[row({ status: "running", trigger: "manual" }, "Compacting context…")]}
      />
    );
    expect(screen.getByRole("status").textContent).toContain("Compacting context…");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("never offers a summary on a failed checkpoint", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          row({ status: "failed", trigger: "auto", summary: "stale" }, "Context compaction failed")
        ]}
      />
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector('[data-compaction="failed"]')).not.toBeNull();
  });

  it("drops a malformed checkpoint instead of rendering a broken row", () => {
    const message = readChatMessage(row({ status: "exploded" }, "Context compacted"));
    expect(message?.compaction).toBeUndefined();
    expect(message?.text).toBe("Context compacted");
  });
});
