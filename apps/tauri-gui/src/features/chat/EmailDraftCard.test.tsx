// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EmailDraftView } from "../../domain/email-draft.js";
import { EmailDraftCard, type EmailDraftActions } from "./EmailDraftCard.js";

const draft: EmailDraftView = {
  to: ["legal@example.com"],
  cc: [],
  bcc: [],
  subject: "Need assessment",
  body: "Hello,\n\nPlease review.",
  mailtoUrl: "mailto:legal@example.com?subject=Need%20assessment"
};

function actions(): EmailDraftActions {
  return {
    sessionId: "chat-1",
    update: vi.fn(async () => ({ success: true, mailtoUrl: "mailto:legal@example.com?saved" })),
    openMail: vi.fn(async () => undefined)
  };
}

describe("EmailDraftCard", () => {
  it("shows every field editable, Cc and Bcc included", () => {
    render(<EmailDraftCard mode="light" messageId="m1" draft={draft} actions={actions()} />);
    expect((screen.getByLabelText("To") as HTMLInputElement).value).toBe("legal@example.com");
    expect((screen.getByLabelText("Cc") as HTMLInputElement).placeholder).toBe("Add recipients");
    expect(screen.getByLabelText("Bcc")).toBeTruthy();
    expect((screen.getByLabelText("Subject") as HTMLInputElement).value).toBe("Need assessment");
    fireEvent.click(screen.getByLabelText("Message"));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe(draft.body);
  });

  it("renders a markdown body, and edits it raw while focused", () => {
    const markdown = {
      ...draft,
      body: "Hello,\n\n**Please** review:\n\n- the contract\n- the NDA"
    };
    const { container } = render(
      <EmailDraftCard mode="light" messageId="m1" draft={markdown} actions={actions()} />
    );
    const rendered = container.querySelector("[data-email-body='rendered']");
    expect(rendered?.querySelector("strong")?.textContent).toBe("Please");
    expect(rendered?.querySelectorAll("li")).toHaveLength(2);
    expect(rendered?.textContent).not.toContain("**");
    expect(container.querySelector("textarea")).toBeNull();

    fireEvent.click(screen.getByLabelText("Message"));
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea.value).toBe(markdown.body);
    expect(document.activeElement).toBe(textarea);
    fireEvent.change(textarea, { target: { value: "Short **note**" } });
    fireEvent.blur(textarea);
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.querySelector("[data-email-body='rendered'] strong")?.textContent).toBe(
      "note"
    );
  });

  it("shows the editor with its placeholder while the body is empty", () => {
    render(
      <EmailDraftCard
        mode="light"
        messageId="m1"
        draft={{ ...draft, body: "" }}
        actions={actions()}
      />
    );
    const textarea = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea.placeholder).not.toBe("");
  });

  it("flushes the edit, then opens the returned mailto URL", async () => {
    const handlers = actions();
    render(<EmailDraftCard mode="light" messageId="m1" draft={draft} actions={handlers} />);
    fireEvent.change(screen.getByLabelText("Cc"), { target: { value: "ops@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Open in Mail" }));
    await waitFor(() =>
      expect(handlers.openMail).toHaveBeenCalledWith("mailto:legal@example.com?saved")
    );
    expect(handlers.update).toHaveBeenCalledWith(
      "m1",
      expect.objectContaining({ cc: ["ops@example.com"] })
    );
  });

  it("shows the save failure and does not open the mail client", async () => {
    const handlers = actions();
    handlers.update = vi.fn(async () => ({ success: false, reason: "Message not found" }));
    render(<EmailDraftCard mode="light" messageId="m1" draft={draft} actions={handlers} />);
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Open in Mail" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("Message not found")
    );
    expect(handlers.openMail).not.toHaveBeenCalled();
  });

  it("shows an opener failure inline", async () => {
    const handlers = actions();
    handlers.openMail = vi.fn(async () => {
      throw new Error("No mail client");
    });
    render(<EmailDraftCard mode="light" messageId="m1" draft={draft} actions={handlers} />);
    fireEvent.click(screen.getByRole("button", { name: "Open in Mail" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("No mail client"));
  });

  it("copies the body", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<EmailDraftCard mode="light" messageId="m1" draft={draft} actions={actions()} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(draft.body);
    await waitFor(() => expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy());
  });
});
