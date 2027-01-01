// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { currentToast, dismissToast } from "../../application/toast-store.js";
import { handBackDraft } from "../../application/composer-drafts.js";
import { Composer, type ComposerProps } from "./Composer.js";
import type {
  ComposerQueueActions,
  ComposerQueueItemView
} from "../../application/composer-queue.js";

function props(overrides: Partial<ComposerProps> = {}): ComposerProps {
  return {
    mode: "light",
    ready: true,
    generating: false,
    onSend: async () => ({ ok: true, queued: false }),
    onCancel: async () => {},
    ...overrides
  };
}

function queued(id: string, text: string): ComposerQueueItemView {
  return {
    id,
    text,
    attachmentCount: 0,
    steerable: true,
    steerBlockedReason: null,
    steer: false,
    goal: false,
    queuedAt: 1
  };
}

function queueActions(overrides: Partial<ComposerQueueActions> = {}) {
  return {
    remove: vi.fn(async (_id: string | null) => {}),
    edit: vi.fn(async (_id: string | null, _text: string) => true),
    hold: vi.fn((_id: string) => () => {}),
    steer: vi.fn(async (_id: string): Promise<{ success: boolean; reason?: string }> => ({
      success: true
    })),
    ...overrides
  };
}

/** Several queued messages are one summary line; their rows show after Show queue. A single one is a row already. */
function showQueue(): void {
  const toggle = screen.queryByRole("button", { name: "Show all queued messages" });
  if (toggle) fireEvent.click(toggle);
}

describe("Composer", () => {
  it("shows its suggestions above the field only while the field is empty", () => {
    render(<Composer {...props({ suggestions: <button type="button">3 alternatives</button> })} />);
    expect(screen.getByRole("button", { name: "3 alternatives" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hello" } });
    expect(screen.queryByRole("button", { name: "3 alternatives" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "3 alternatives" })).toBeTruthy();
  });

  it("shows its suggestions above the field only while the field is empty", () => {
    render(<Composer {...props({ suggestions: <button type="button">3 alternatives</button> })} />);
    expect(screen.getByRole("button", { name: "3 alternatives" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hello" } });
    expect(screen.queryByRole("button", { name: "3 alternatives" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "3 alternatives" })).toBeTruthy();
  });

  it("sends the draft on Enter and clears it on success", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(<Composer {...props({ onSend })} />);
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "Hello" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("Hello"));
    await waitFor(() =>
      expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("")
    );
  });

  it("with no model, Enter keeps the draft and opens the providers instead of sending", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    const onOpenProviders = vi.fn();
    render(<Composer {...props({ onSend, activeModel: null, onOpenProviders })} />);
    expect(screen.getByRole("button", { name: /model/i }).textContent).toContain("Choose a model");
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "Hello" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(onOpenProviders).toHaveBeenCalledTimes(1));
    expect(onSend).not.toHaveBeenCalled();
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Hello");
  });

  it("a refusal with a remedy opens it, keeps the draft and shows no error", async () => {
    const onSend = vi.fn(async () => ({
      ok: false,
      queued: false,
      reason: "No provider selected",
      remedy: "open_providers" as const
    }));
    const onOpenProviders = vi.fn();
    render(<Composer {...props({ onSend, activeModel: "alpha-7b", onOpenProviders })} />);
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "Hello" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(onOpenProviders).toHaveBeenCalledTimes(1));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Hello");
    expect(screen.queryByText(/No provider selected/)).toBeNull();
  });

  it("keeps Shift+Enter as a newline and never sends blanks", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(<Composer {...props({ onSend })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "a" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    expect(onSend).not.toHaveBeenCalled();
  });

  it("keeps the draft and reports failures without retrying", async () => {
    const onSend = vi.fn(async () => ({ ok: false, queued: false, reason: "denied" }));
    render(<Composer {...props({ onSend })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Keep me" } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("denied"));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).value).toBe("Keep me");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("blocks double-send while a send is in flight", async () => {
    let release!: (v: { ok: boolean; queued: boolean }) => void;
    const gate = new Promise<{ ok: boolean; queued: boolean }>((resolve) => {
      release = resolve;
    });
    const onSend = vi.fn(async () => gate);
    render(<Composer {...props({ onSend })} />);
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "Hi" } });
    fireEvent.click(screen.getByLabelText("Send"));
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    release({ ok: true, queued: false });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
  });

  it("shows Cancel while generating and lists queued follow-ups in FIFO order", async () => {
    const onCancel = vi.fn(async () => {});
    const actions = queueActions();
    render(
      <Composer
        {...props({
          generating: true,
          onCancel,
          queue: [queued("q1", "first"), queued("q2", "second")],
          queueActions: actions
        })}
      />
    );
    fireEvent.click(screen.getByLabelText("Stop"));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText("first")).toBeDefined();
    expect(screen.queryAllByLabelText("Queued follow-up")).toHaveLength(0);
    showQueue();
    const rows = screen.getAllByLabelText("Queued follow-up");
    expect(rows.map((row) => row.getAttribute("data-queue-id"))).toEqual(["q1", "q2"]);
    expect(rows[0]?.textContent).toContain("first");
    fireEvent.click(screen.getAllByLabelText("Remove queued follow-up")[1]!);
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith("q2"));
  });

  it("steers one queued follow-up and reports a refusal inline", async () => {
    const actions = queueActions({
      steer: vi.fn(async () => ({ success: false, reason: "not_found" }))
    });
    render(
      <Composer
        {...props({ generating: true, queue: [queued("q1", "now")], queueActions: actions })}
      />
    );
    showQueue();
    fireEvent.click(screen.getByLabelText("Send queued follow-up now"));
    await waitFor(() => expect(actions.steer).toHaveBeenCalledWith("q1"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("already left the queue")
    );
  });

  it("disables Steer for runtime-unsteerable items and items already steering", () => {
    const actions = queueActions();
    render(
      <Composer
        {...props({
          generating: true,
          queue: [
            { ...queued("q1", "with file"), steerable: false },
            { ...queued("q2", "going"), steer: true },
            // Attachments alone never decide steerability — the runtime does.
            { ...queued("q3", "free"), attachmentCount: 1 }
          ],
          queueActions: actions
        })}
      />
    );
    showQueue();
    const [afterRun, steering, free] = screen.getAllByLabelText(
      "Send queued follow-up now"
    ) as HTMLButtonElement[];
    expect(afterRun?.disabled).toBe(true);
    expect(afterRun?.title).toBe("Runs after the current task");
    fireEvent.click(afterRun!);
    expect(actions.steer).not.toHaveBeenCalled();
    expect(steering?.disabled).toBe(true);
    expect(free?.disabled).toBe(false);
    expect(screen.getByLabelText("Follow-up waiting for the current step").textContent).toContain(
      "going"
    );
  });

  it("captions a hook-blocked steer under the item and nothing otherwise", () => {
    render(
      <Composer
        {...props({
          generating: true,
          queue: [
            { ...queued("q1", "blocked"), steerBlockedReason: "Policy hook said no" },
            queued("q2", "plain")
          ],
          queueActions: queueActions()
        })}
      />
    );
    showQueue();
    const captions = screen.getAllByTestId("queue-steer-blocked");
    expect(captions).toHaveLength(1);
    expect(captions[0]?.textContent).toContain("Policy hook said no");
    expect(captions[0]?.closest("li")?.getAttribute("data-queue-id")).toBe("q1");
  });

  it("edits one queued follow-up in place", async () => {
    const actions = queueActions();
    render(
      <Composer
        {...props({
          generating: true,
          queue: [queued("q1", "first"), queued("q2", "second")],
          queueActions: actions
        })}
      />
    );
    showQueue();
    fireEvent.click(screen.getAllByLabelText("Edit queued follow-up")[1]!);
    const input = screen.getByRole("textbox", { name: "Queued follow-up text" });
    fireEvent.change(input, { target: { value: "second, revised" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(actions.edit).toHaveBeenCalledWith("q2", "second, revised"));
    await waitFor(() =>
      expect(screen.queryByRole("textbox", { name: "Queued follow-up text" })).toBeNull()
    );
  });

  it("keeps an open queue edit when the entry before it leaves", () => {
    const view = (queue: ComposerQueueItemView[]) => (
      <Composer {...props({ generating: true, queue, queueActions: queueActions() })} />
    );
    const { rerender } = render(view([queued("q1", "first"), queued("q2", "second")]));
    showQueue();
    fireEvent.click(screen.getAllByLabelText("Edit queued follow-up")[1]!);
    const input = () =>
      screen.getByRole("textbox", { name: "Queued follow-up text" }) as HTMLInputElement;
    fireEvent.change(input(), { target: { value: "half revised" } });
    rerender(view([queued("q2", "second")]));
    expect(input().value).toBe("half revised");
  });

  it("shows the folder from the chip, changes it from its menu and clears it", async () => {
    const onClearWorkingFolder = vi.fn(async () => true);
    const onPickWorkingFolder = vi.fn(async () => true);
    const onShowWorkingFolder = vi.fn();
    render(
      <Composer
        {...props({
          surface: "chat",
          workingFolder: "/Users/dev/Inbox",
          onClearWorkingFolder,
          onPickWorkingFolder,
          onShowWorkingFolder
        })}
      />
    );
    const chip = screen.getByRole("group", { name: "Working folder" });
    expect(chip.textContent).toContain("Inbox");
    fireEvent.click(screen.getByRole("button", { name: "Show working folder (Inbox)" }));
    expect(onShowWorkingFolder).toHaveBeenCalledTimes(1);
    expect(onPickWorkingFolder).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Working folder options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Change working folder/ }));
    await waitFor(() => expect(onPickWorkingFolder).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "Working folder options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Remove working folder/ }));
    expect(onClearWorkingFolder).toHaveBeenCalledTimes(1);
  });

  it("makes the chip itself change the folder when the host cannot show its files", async () => {
    const onPickWorkingFolder = vi.fn(async () => true);
    render(
      <Composer
        {...props({ surface: "chat", workingFolder: "/Users/dev/Inbox", onPickWorkingFolder })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Change working folder (Inbox)" }));
    await waitFor(() => expect(onPickWorkingFolder).toHaveBeenCalledTimes(1));
  });

  it("disables input until the transport is ready", () => {
    render(<Composer {...props({ ready: false })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(box.disabled).toBe(true);
    expect(box.placeholder).toBe("Connecting…");
  });

  it("keeps the compact Swift composer geometry in an empty chat", () => {
    render(<Composer {...props({ surface: "chat" })} />);
    const message = screen.getByLabelText("Message");
    // One Palatino line (14pt → 19px) + the 14px insets above and below.
    expect(message.style.minHeight).toBe("47px");
    expect(message.style.textAlign).toBe("start");
    expect(message.style.fontFamily).toContain("Mokun Prose");
    expect(message.className).toContain("mokun-prose-body");
  });

  it("sets the Code composer in the sans two points under the chat size", () => {
    render(<Composer {...props({ surface: "code" })} />);
    const message = screen.getByLabelText("Message");
    // One Geist line (14pt → 12pt → 16px) + the 14px insets above and below.
    expect(message.style.minHeight).toBe("44px");
    expect(message.style.fontSize).toBe("12px");
    expect(message.style.fontFamily).toContain("Geist Sans");
    expect(message.className).not.toContain("mokun-prose-body");
    expect(message.className).toContain("cx-composer-field");
  });

  it("shows the slash palette, selects on Enter, then sends with the hint", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    const commands = [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }];
    render(<Composer {...props({ onSend, commands, surface: "code" })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "/rev" } });
    expect(screen.getByRole("listbox")).toBeDefined();

    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe("/review ");

    fireEvent.change(box, { target: { value: "/review the code" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith(
        "/review the code",
        expect.objectContaining({ commandHint: expect.objectContaining({ id: "review" }) })
      )
    );
  });

  it("says when no command matches and still sends the text; a path is no search", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    const commands = [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }];
    render(<Composer {...props({ onSend, commands, surface: "code" })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "/srv/data" } });
    expect(screen.queryByText("No command matches")).toBeNull();
    fireEvent.change(box, { target: { value: "/nosuch" } });
    expect(screen.getByText("No command matches")).toBeDefined();
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() => expect(onSend).toHaveBeenCalled());
  });

  it("completes an agent after a leading @ and inserts its handle", () => {
    const agents = [
      { name: "morning", title: "Morning overview", description: "Summarize tickets" },
      { name: "tidy", title: "Tidy the inbox", description: "" }
    ].map((entry) => ({
      ...entry,
      prompt: "x",
      source: "project",
      readOnly: false,
      tools: [],
      triggers: [],
      grants: [],
      notifyMode: "always" as const,
      grantLabels: [],
      paused: false,
      waiting: false,
      status: "idle" as const,
      statusLabel: "Not run yet"
    }));
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(<Composer {...props({ onSend, agents })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "@mor" } });
    expect(screen.getByRole("option", { name: /@morning/ })).toBeDefined();
    expect(screen.queryByRole("option", { name: /@tidy/ })).toBeNull();

    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe("@morning ");
    // Past the handle the palette is closed: Enter sends.
    fireEvent.change(box, { target: { value: "@morning only urgent" } });
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    expect(onSend).toHaveBeenCalledWith("@morning only urgent");
  });

  it("opens no @ palette while no agents are known", () => {
    render(<Composer {...props()} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "@mor" } });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows a page element picked in the Canvas as a chip on the code surface", () => {
    const onRemove = vi.fn();
    render(
      <Composer
        {...props({
          surface: "code",
          attachments: [
            {
              clientId: "pick-1",
              label: "Heading “Pricing” in home/index.html",
              status: "ready",
              ipcId: "att-1"
            }
          ],
          attachmentActions: { retry: vi.fn(), remove: onRemove }
        })}
      />
    );
    expect(screen.getByTitle("Heading “Pricing” in home/index.html")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /^Remove Heading/ }));
    expect(onRemove).toHaveBeenCalledWith("pick-1");
  });

  it("tints #file references in the editor backdrop, never the leading command its chip shows", () => {
    const commands = [{ id: "review", label: "Review", category: "Code", detail: "Find bugs" }];
    render(<Composer {...props({ commands, surface: "code" })} />);
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "/review #src/app.ts now" } });
    const backdrop = screen.getByTestId("composer-highlight-backdrop");
    expect(backdrop.textContent).toBe("/review #src/app.ts now");
    const tinted = [...backdrop.querySelectorAll("[data-highlight]")].map((node) => [
      node.getAttribute("data-highlight"),
      node.textContent
    ]);
    expect(tinted).toEqual([["file", "#src/app.ts"]]);
    expect(box.style.color).toBe("transparent");
  });

  it("forwards only session MCP pins on chat-surface send", async () => {
    const onSend = vi.fn(async () => ({ ok: true, queued: false }));
    render(
      <Composer
        {...props({
          onSend,
          surface: "chat",
          sessionChatMcpServers: ["github"],
          onPatchPins: () => {}
        })}
      />
    );
    const box = screen.getByLabelText("Message");
    fireEvent.change(box, { target: { value: "search docs" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: false });
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith("search docs", { chatMcpServers: ["github"] })
    );
  });

  it("patches MCP pins with the server list only", async () => {
    const onPatchPins = vi.fn();
    render(
      <Composer
        {...props({
          surface: "chat",
          sessionChatMcpServers: [],
          onPatchPins,
          onLoadMcpServers: async () => [{ name: "github", enabled: true }]
        })}
      />
    );
    fireEvent.click(screen.getByLabelText("Add"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Connectors/ }));
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Github/ }));
    expect(onPatchPins).toHaveBeenCalledWith({ chatMcpServers: ["github"] });
  });

  it("keeps each chat's unsent draft and keeps the text of a chat that first gets its id", () => {
    const view = (sessionId: string | null) => <Composer {...props({ sessionId })} />;
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    const { rerender } = render(view(null));
    fireEvent.change(field(), { target: { value: "typed before the id" } });
    rerender(view("a"));
    expect(field().value).toBe("typed before the id");
    rerender(view("b"));
    expect(field().value).toBe("");
    fireEvent.change(field(), { target: { value: "draft of b" } });
    rerender(view("a"));
    expect(field().value).toBe("typed before the id");
    rerender(view("b"));
    expect(field().value).toBe("draft of b");
    rerender(view(null));
    expect(field().value).toBe("");
  });

  it("restores a stored draft when the focus passes through no chat, and lets a seed win over the swap", () => {
    const view = (sessionId: string | null, seedDraft?: { text: string; nonce: number }) => (
      <Composer {...props({ sessionId, ...(seedDraft ? { seedDraft } : {}) })} />
    );
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    const { rerender } = render(view("c"));
    fireEvent.change(field(), { target: { value: "draft of c" } });
    rerender(view("d"));
    fireEvent.change(field(), { target: { value: "draft of d" } });
    rerender(view("c"));
    rerender(view(null));
    expect(field().value).toBe("");
    rerender(view("d"));
    expect(field().value).toBe("draft of d");
    rerender(view("c", { text: "seeded", nonce: 1 }));
    expect(field().value).toBe("seeded");
  });

  it("brings every chat's draft back after the composer was unmounted", () => {
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    const first = render(<Composer {...props({ sessionId: "kept-1" })} />);
    fireEvent.change(field(), { target: { value: "half a thought" } });
    first.rerender(<Composer {...props({ sessionId: "kept-2" })} />);
    fireEvent.change(field(), { target: { value: "another one" } });
    first.unmount();
    const again = render(<Composer {...props({ sessionId: "kept-2" })} />);
    expect(field().value).toBe("another one");
    again.rerender(<Composer {...props({ sessionId: "kept-1" })} />);
    expect(field().value).toBe("half a thought");
  });

  it("does not bring a sent text back when the composer left while sending", async () => {
    let finish!: () => void;
    const onSend = () =>
      new Promise<{ ok: true; queued: boolean }>((resolve) => {
        finish = () => resolve({ ok: true, queued: false });
      });
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    const first = render(<Composer {...props({ sessionId: "sent-1", onSend })} />);
    fireEvent.change(field(), { target: { value: "send me" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    first.unmount();
    finish();
    await Promise.resolve();
    await Promise.resolve();
    render(<Composer {...props({ sessionId: "sent-1" })} />);
    expect(field().value).toBe("");
  });

  it("shows a text handed back to its chat, after whatever was typed meanwhile", () => {
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    render(<Composer {...props({ sessionId: "back-1" })} />);
    act(() => handBackDraft("another", "not this one"));
    expect(field().value).toBe("");
    act(() => handBackDraft("back-1", "fix the build"));
    expect(field().value).toBe("fix the build");
    fireEvent.change(field(), { target: { value: "newer" } });
    act(() => handBackDraft("back-1", "fix the build"));
    expect(field().value).toBe("newer\nfix the build");
  });

  it("returns the earlier draft when an edit ends, and never files the edited text as one", () => {
    const seeds = [null, { text: "Old question", nonce: 1 }, { text: "Old question", nonce: 2 }];
    const view = (sessionId: string, editing: boolean, nonce: number) => (
      <Composer
        {...props({
          sessionId,
          seedDraft: seeds[nonce] ?? null,
          editing: editing ? { messageId: "u2", onCancel: () => {} } : null
        })}
      />
    );
    const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
    const { rerender } = render(view("edit-1", false, 0));
    fireEvent.change(field(), { target: { value: "unsent" } });
    rerender(view("edit-1", true, 1));
    expect(field().value).toBe("Old question");
    rerender(view("edit-1", false, 1));
    expect(field().value).toBe("unsent");
    rerender(view("edit-1", true, 2));
    rerender(view("edit-2", false, 2));
    expect(field().value).toBe("");
    rerender(view("edit-1", false, 2));
    expect(field().value).toBe("unsent");
  });

  it("shows the editing chip with the message text, cancels on Esc, and sends from there", async () => {
    const onCancel = vi.fn();
    const onSend = vi.fn(async () => ({ ok: true as const, queued: false as const }));
    render(
      <Composer
        {...props({
          onSend,
          seedDraft: { text: "Second question", nonce: 1 },
          editing: { messageId: "u2", onCancel }
        })}
      />
    );
    const field = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(field.value).toBe("Second question");
    expect(screen.getByLabelText("Cancel editing message").textContent).toContain(
      "Editing message — replaces everything after it, files stay as they are"
    );
    fireEvent.keyDown(field, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByLabelText("Cancel editing message"));
    expect(onCancel).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("Second question"));
  });

  it("stops the run on Esc, but leaves Esc to an edit", () => {
    const onCancel = vi.fn(async () => {});
    const endEdit = vi.fn();
    const editing = { messageId: "u2", onCancel: endEdit };
    const view = render(<Composer {...props({ generating: true, onCancel, editing })} />);
    const esc = () => fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape" });
    esc();
    expect(endEdit).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
    view.rerender(<Composer {...props({ generating: true, onCancel })} />);
    esc();
    esc();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("returns Stop to ready and tells why when the cancel is refused", async () => {
    const onCancel = vi.fn(async () => {
      throw new Error("nothing to stop");
    });
    render(<Composer {...props({ generating: true, onCancel })} />);
    fireEvent.click(screen.getByLabelText("Stop"));
    await waitFor(() => expect(currentToast()?.text).toBe("nothing to stop"));
    expect(currentToast()?.isError).toBe(true);
    expect((screen.getByLabelText("Stop") as HTMLButtonElement).disabled).toBe(false);
    dismissToast();
  });

  it("keeps the field enabled and focused while a send is in flight", async () => {
    let finish: (value: { ok: true; queued: false }) => void = () => {};
    const onSend = vi.fn(
      () =>
        new Promise<{ ok: true; queued: false }>((resolve) => {
          finish = resolve;
        })
    );
    render(<Composer {...props({ onSend })} />);
    const field = screen.getByLabelText("Message") as HTMLTextAreaElement;
    field.focus();
    fireEvent.change(field, { target: { value: "hello" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(field.disabled).toBe(false);
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
    finish({ ok: true, queued: false });
    await waitFor(() => expect(field.value).toBe(""));
  });
});
