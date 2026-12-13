// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MessageRow, MessageRows, type MessageActionHandlers } from "./MessageRows.js";
import type { ChatMessage } from "../../domain/presentation.js";
import { standaloneRowScope } from "./row-scope.js";

const base = { createdAt: 0 };
const toolBase = {
  kind: "tool",
  phase: "completed",
  title: "Follow-ups",
  summary: "",
  icon: "tool"
};
const followUpsRow = (id: string, order: number) => ({
  ...base,
  id,
  order,
  role: "tool",
  text: "ok",
  presentation: { ...toolBase, followUps: { suggestions: ["Zeig mir mehr"] } }
});
const send = vi.fn(async () => ({ ok: true, queued: false }));
const withChips: MessageActionHandlers = {
  onCopy: vi.fn(),
  onRegenerate: vi.fn(),
  onEdit: vi.fn(),
  onRewind: vi.fn(),
  onFork: vi.fn(),
  followUps: { send }
};

describe("MessageRows cards", () => {
  it("draws the follow-up chips under the newest turn", () => {
    render(
      <MessageRows
        mode="light"
        actions={withChips}
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Cafés?" },
          { ...base, id: "a1", order: 2, role: "assistant", text: "Try these." },
          followUpsRow("fu", 3)
        ]}
      />
    );
    expect(screen.getByRole("button", { name: "Zeig mir mehr" })).toBeTruthy();
  });

  it("hides chips of an older turn", () => {
    render(
      <MessageRows
        mode="light"
        actions={withChips}
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Cafés?" },
          followUpsRow("fu", 2),
          { ...base, id: "u2", order: 3, role: "user", text: "Danke" },
          { ...base, id: "a2", order: 4, role: "assistant", text: "Gern." }
        ]}
      />
    );
    expect(screen.queryByRole("button", { name: "Zeig mir mehr" })).toBeNull();
  });

  it("draws no chips while the follow-up port is withheld (a run is in progress)", () => {
    const { container } = render(
      <MessageRows
        mode="light"
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Cafés?" },
          followUpsRow("fu", 2)
        ]}
      />
    );
    expect(screen.queryByRole("button", { name: "Zeig mir mehr" })).toBeNull();
    expect(container.querySelector("[data-role='tool']")).toBeNull();
  });

  it("draws the place card from a show_places row", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "pl",
            order: 1,
            role: "tool",
            text: "ok",
            presentation: {
              ...toolBase,
              places: {
                places: [
                  {
                    name: "Café Beispiel",
                    searchQuery: "Café Beispiel",
                    appleMapsUrl: "https://maps.apple.com/?q=Caf%C3%A9",
                    googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9"
                  }
                ]
              }
            }
          }
        ]}
      />
    );
    expect(screen.getByText("Café Beispiel")).toBeTruthy();
    expect(screen.getByText("Places")).toBeTruthy();
  });

  it("draws an attached e-mail draft inside the answer row, before its footer", () => {
    const card: ChatMessage = {
      ...base,
      id: "em",
      order: 2,
      role: "tool",
      text: "drafted",
      audience: "user",
      presentation: {
        ...toolBase,
        emailDraft: {
          to: ["legal@example.com"],
          cc: [],
          bcc: [],
          subject: "Contract review",
          body: "Hello",
          mailtoUrl: "mailto:legal@example.com"
        }
      }
    } as ChatMessage;
    const answer: ChatMessage = {
      ...base,
      id: "a1",
      order: 3,
      role: "assistant",
      text: "Here is the draft.",
      audience: "user",
      attachedCards: [card]
    };
    const { container } = render(
      <MessageRow
        mode="light"
        message={answer}
        scope={standaloneRowScope(answer)}
        actions={withChips}
      />
    );
    const row = container.querySelector("[data-role='assistant']");
    const draft = row?.querySelector("[data-email-draft]");
    const footer = row?.querySelector("[data-role='assistant-footer']");
    expect(draft).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(draft!.compareDocumentPosition(footer!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
