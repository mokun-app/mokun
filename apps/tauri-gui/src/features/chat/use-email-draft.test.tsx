// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { EmailDraftFields, EmailDraftView } from "../../domain/email-draft.js";
import {
  EMAIL_DRAFT_SAVE_DELAY_MS,
  unsavedEmailDrafts,
  useEmailDraftEditor,
  type EmailDraftSaveReply
} from "./use-email-draft.js";

const draft: EmailDraftView = {
  to: ["legal@example.com"],
  cc: [],
  bcc: [],
  subject: "Need assessment",
  body: "Hello",
  mailtoUrl: "mailto:legal@example.com"
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type Update = (id: string, fields: EmailDraftFields) => Promise<EmailDraftSaveReply>;

function setup(
  update: Mock<Update> = vi.fn<Update>(async () => ({ success: true, mailtoUrl: "mailto:saved" }))
) {
  const view = renderHook(
    (props: { draft: EmailDraftView }) =>
      useEmailDraftEditor({ messageId: "m1", draft: props.draft, update }),
    {
      initialProps: { draft }
    }
  );
  return { ...view, update };
}

describe("useEmailDraftEditor", () => {
  it("seeds the rows from the presentation", () => {
    const { result } = setup();
    expect(result.current.form).toEqual({
      to: "legal@example.com",
      cc: "",
      bcc: "",
      subject: "Need assessment",
      body: "Hello"
    });
  });

  it("saves once, after the pause, with split recipients", async () => {
    const { result, update } = setup();
    act(() => result.current.setField("cc", "a@example.com; b@example.com"));
    act(() => result.current.setField("body", "Hello there"));
    await act(() => vi.advanceTimersByTimeAsync(EMAIL_DRAFT_SAVE_DELAY_MS - 1));
    expect(update).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith("m1", {
      to: ["legal@example.com"],
      cc: ["a@example.com", "b@example.com"],
      bcc: [],
      subject: "Need assessment",
      body: "Hello there"
    });
  });

  it("does not clobber unsaved typing when the presentation updates", async () => {
    const { result, rerender } = setup();
    act(() => result.current.setField("body", "Typing in progress"));
    rerender({ draft: { ...draft, body: "Server copy", subject: "Server subject" } });
    expect(result.current.form.body).toBe("Typing in progress");
    expect(result.current.form.subject).toBe("Need assessment");
  });

  it("takes a newer presentation while there are no edits", () => {
    const { result, rerender } = setup();
    rerender({ draft: { ...draft, subject: "Reworded", mailtoUrl: "mailto:new" } });
    expect(result.current.form.subject).toBe("Reworded");
  });

  it("flush saves immediately and returns the runtime URL", async () => {
    const { result, update } = setup();
    act(() => result.current.setField("subject", "Final subject"));
    let flushed: unknown;
    await act(async () => {
      flushed = await result.current.flush();
    });
    expect(flushed).toEqual({ ok: true, mailtoUrl: "mailto:saved" });
    expect(update).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(EMAIL_DRAFT_SAVE_DELAY_MS * 2));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("lets a quit wait for an edit typed just before it", async () => {
    const { result, update } = setup();
    const changed = vi.fn();
    const off = unsavedEmailDrafts.subscribe(changed);
    expect(unsavedEmailDrafts.isDirty()).toBe(false);
    act(() => result.current.setField("subject", "Tide table for March"));
    expect(unsavedEmailDrafts.isDirty()).toBe(true);
    await act(async () => {
      await unsavedEmailDrafts.flush();
    });
    expect(update.mock.calls.map((call) => call[1].subject)).toEqual(["Tide table for March"]);
    expect(unsavedEmailDrafts.isDirty()).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
    off();
  });

  it("flush without edits returns the presentation URL and saves nothing", async () => {
    const { result, update } = setup();
    let flushed: unknown;
    await act(async () => {
      flushed = await result.current.flush();
    });
    expect(flushed).toEqual({ ok: true, mailtoUrl: "mailto:legal@example.com" });
    expect(update).not.toHaveBeenCalled();
  });

  it("serializes saves so the second one carries the latest rows", async () => {
    let release: (() => void) | undefined;
    const update = vi
      .fn<Update>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ success: true, mailtoUrl: "mailto:first" });
          })
      )
      .mockResolvedValue({ success: true, mailtoUrl: "mailto:second" });
    const { result } = setup(update);
    act(() => result.current.setField("body", "one"));
    const first = result.current.flush();
    await act(() => vi.advanceTimersByTimeAsync(0));
    act(() => result.current.setField("body", "two"));
    const second = result.current.flush();
    await act(async () => {
      release?.();
      await first;
    });
    await expect(second).resolves.toEqual({ ok: true, mailtoUrl: "mailto:second" });
    expect(update.mock.calls.map((call) => call[1].body)).toEqual(["one", "two"]);
  });

  it("reports a failed save and keeps the rows dirty", async () => {
    const update = vi.fn<Update>(async () => ({ success: false, reason: "Message not found" }));
    const { result } = setup(update);
    act(() => result.current.setField("subject", "Edited"));
    let flushed: unknown;
    await act(async () => {
      flushed = await result.current.flush();
    });
    expect(flushed).toEqual({ ok: false, reason: "Message not found" });
    expect(result.current.saveError).toBe("Message not found");
    expect(result.current.form.subject).toBe("Edited");
  });

  it("saves a pending edit when the card unmounts", async () => {
    const { result, unmount, update } = setup();
    act(() => result.current.setField("body", "Last words"));
    unmount();
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
