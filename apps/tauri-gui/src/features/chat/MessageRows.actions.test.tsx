// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MessageRows, type MessageActionHandlers } from "./MessageRows.js";
import { fakeReadAloudController } from "../../application/speech/speech-test-kit.js";
import { stopReadAloud } from "./read-aloud.js";

const kit = vi.hoisted(() => ({ controller: null as unknown }));

vi.mock("../../application/speech/speech-defaults.js", () => ({
  readAloudController: () => kit.controller
}));

const row = (id: string): HTMLElement => document.getElementById(`message-${id}`)!;

beforeEach(() => {
  kit.controller = fakeReadAloudController();
});

afterEach(() => {
  stopReadAloud();
  vi.unstubAllGlobals();
});

const base = { createdAt: 0 };

// `actions` is what the runtime sends for a chat-surface transcript: the latest
// answer regenerates, an older one forks, a user message edits and forks.
const conversation = [
  {
    ...base,
    id: "u1",
    order: 1,
    role: "user",
    text: "First question",
    checkpointRunId: "run-1",
    actions: ["edit", "fork"]
  },
  { ...base, id: "a1", order: 2, role: "assistant", text: "First answer", actions: ["fork"] },
  {
    ...base,
    id: "t1",
    order: 3,
    role: "tool",
    text: "boom",
    isError: true,
    toolName: "workspace_read",
    toolCallId: "call-1"
  },
  { ...base, id: "u2", order: 4, role: "user", text: "Second question", actions: ["edit", "fork"] },
  {
    ...base,
    id: "a2",
    order: 5,
    role: "assistant",
    text: "Second answer",
    actions: ["regenerate"]
  }
];

function handlers(overrides: Partial<MessageActionHandlers> = {}): MessageActionHandlers {
  return {
    onCopy: vi.fn(),
    onRegenerate: vi.fn(),
    onEdit: vi.fn(),
    onRewind: vi.fn(),
    onFork: vi.fn(),
    ...overrides
  };
}

describe("MessageRows actions", () => {
  it("puts the turn's created-file cards under its final answer only", () => {
    const turn = [
      { ...base, id: "u1", order: 1, role: "user", text: "Build a onepager" },
      { ...base, id: "a1", order: 2, role: "assistant", text: "Building it." },
      {
        ...base,
        id: "a2",
        order: 4,
        role: "assistant",
        text: "Here it is.",
        turnPresentation: {
          turnId: "t1",
          startedAt: 1,
          steps: [],
          deliverableFiles: [
            {
              path: "/data/p/chats/s1/skill_output/onepager.html",
              displayName: "onepager.html",
              kind: "html"
            }
          ]
        }
      }
    ];
    const openInCanvas = vi.fn();
    const actions = handlers({
      createdFiles: {
        artifacts: [
          {
            path: "skill_output/onepager.html",
            displayName: "onepager.html",
            size: 1,
            modifiedAt: 1,
            origin: "generated",
            source: "Session deliverables",
            absolutePath: "/data/p/chats/s1/skill_output/onepager.html"
          }
        ],
        roots: { sessionRoot: "/data/p/chats/s1", libraryRoot: "/data/p/library" },
        revealLabel: "Show in Finder",
        openInCanvas,
        openWithSystem: vi.fn().mockResolvedValue(undefined),
        openInBrowser: vi.fn().mockResolvedValue(undefined),
        reveal: vi.fn().mockResolvedValue(undefined),
        download: vi.fn().mockResolvedValue(true)
      }
    });
    render(<MessageRows mode="light" messages={turn} actions={actions} />);
    const opens = screen.getAllByRole("button", { name: "Open onepager.html" });
    expect(opens).toHaveLength(1);
    fireEvent.click(opens[0]!);
    expect(openInCanvas).toHaveBeenCalledWith("skill_output/onepager.html");
  });

  it("regenerates an assistant response using the preceding user message", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.click(within(row("a2")).getByLabelText("Regenerate response"));
    expect(actions.onRegenerate).toHaveBeenCalledWith("u2", "a2");
  });

  it("paints no regenerate on an answer whose message lists none", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={[conversation[1]!]} actions={actions} />);
    expect(within(row("a1")).queryByLabelText("Regenerate response")).toBeNull();
    fireEvent.click(within(row("a1")).getByLabelText("Copy response"));
    expect(actions.onCopy).toHaveBeenCalledWith("First answer");
  });

  it("opens the composer on a user message's text instead of editing in the row", () => {
    const onBeginEdit = vi.fn();
    const actions = handlers({ onBeginEdit });
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.click(within(row("u2")).getByLabelText("Edit message"));
    return waitFor(() => expect(onBeginEdit).toHaveBeenCalledWith("u2", "Second question"));
  });

  it("hides every listed action while a run is generating but keeps copy", () => {
    const actions = handlers({ generating: true });
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    expect(within(row("u2")).queryByLabelText("Edit message")).toBeNull();
    expect(within(row("u2")).queryByLabelText("Fork from here")).toBeNull();
    expect(within(row("a2")).queryByLabelText("Regenerate response")).toBeNull();
    expect(within(row("a1")).queryByLabelText("Fork from here")).toBeNull();
    expect(within(row("a2")).getByLabelText("Copy response")).toBeTruthy();
  });

  it("paints rewind exactly on the rows whose actions list it", async () => {
    const code = [
      {
        ...base,
        id: "u1",
        order: 1,
        role: "user",
        text: "First question",
        checkpointRunId: "run-1",
        actions: ["edit", "fork", "rewind"]
      },
      {
        ...base,
        id: "u2",
        order: 2,
        role: "user",
        text: "Second question",
        actions: ["edit", "fork"]
      }
    ];
    const previewRewind = vi.fn(async () => ({
      files: ["src/plan.ts", "src/done.ts"],
      committed: ["src/done.ts"],
      undoable: true
    }));
    const actions = handlers({ previewRewind });
    render(<MessageRows mode="light" messages={code} actions={actions} />);
    fireEvent.click(within(row("u1")).getByLabelText("Restore checkpoint"));
    const dialog = await screen.findByRole("alertdialog");
    expect(previewRewind).toHaveBeenCalledWith("run-1");
    expect(dialog.textContent).toContain("src/plan.ts");
    expect(dialog.textContent).toMatch(/committed since[^]*src\/done\.ts/);
    expect(dialog.textContent).toContain("You can undo this until you send the next message.");
    expect(actions.onRewind).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "Restore files & conversation"
      })
    );
    expect(actions.onRewind).toHaveBeenCalledWith("run-1");
    // u2's message does not list rewind.
    expect(within(row("u2")).queryByLabelText("Restore checkpoint")).toBeNull();
  });

  it("offers Undo on the notice the runtime marks, not on others or while a run is on", () => {
    const notice = {
      ...base,
      id: "n1",
      order: 1,
      role: "system",
      text: "Checkpoint restored",
      noticeKind: "checkpoint_restored"
    };
    const actions = handlers({ onUndoRewind: vi.fn(async () => undefined) });
    const draw = (messages: unknown[], generating = false) => (
      <MessageRows mode="light" messages={messages} actions={{ ...actions, generating }} />
    );
    const marked = [{ ...notice, actions: ["undoRewind"] }];
    const { rerender } = render(draw([notice]));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    rerender(draw(marked, true));
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    rerender(draw(marked));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(actions.onUndoRewind).toHaveBeenCalledOnce();
  });

  it("forks a user message and offers no retry on a failed tool call", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.click(within(row("u2")).getByLabelText("Fork from here"));
    expect(actions.onFork).toHaveBeenCalledWith("u2");
    expect(within(row("t1")).queryByLabelText("Retry")).toBeNull();
  });

  it("forks an older assistant turn from the answer itself", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    fireEvent.click(within(row("a1")).getByLabelText("Fork from here"));
    expect(actions.onFork).toHaveBeenCalledWith("a1");
    expect(within(row("a1")).queryByLabelText("Regenerate response")).toBeNull();
  });

  it("renders assistant footer actions as icon-only chrome", () => {
    const actions = handlers();
    const { container } = render(
      <MessageRows mode="light" messages={conversation} actions={actions} />
    );
    const assistantActions = container.querySelectorAll(
      '[data-role="assistant"] [data-row-actions][data-icon-only="true"]'
    );
    expect(assistantActions.length).toBeGreaterThan(0);
    expect(within(assistantActions[0] as HTMLElement).queryByText("Copy response")).toBeNull();
  });

  it("labels the user footer while it fits and keeps the full name for assistive tech", () => {
    const actions = handlers();
    render(<MessageRows mode="light" messages={conversation} actions={actions} />);
    const bar = row("u1").querySelector("[data-row-actions]") as HTMLElement;
    expect(bar.getAttribute("data-icon-only")).toBeNull();
    const edit = within(bar).getByLabelText("Edit message");
    expect(edit.getAttribute("title")).toBeTruthy();
    expect(within(bar).getByText("Edit message")).toBeTruthy();
    expect(within(bar).getByText("Fork")).toBeTruthy();
    expect(within(bar).getByLabelText("Fork from here")).toBeTruthy();
  });

  it("paints no edit, fork or regenerate on messages without actions", () => {
    const bare = conversation.map((message) => ({ ...message, actions: undefined }));
    render(<MessageRows mode="light" messages={bare} actions={handlers()} />);
    expect(screen.queryAllByLabelText("Edit message")).toHaveLength(0);
    expect(screen.queryAllByLabelText("Fork from here")).toHaveLength(0);
    expect(screen.queryAllByLabelText("Regenerate response")).toHaveLength(0);
    expect(within(row("a2")).getByLabelText("Copy response")).toBeTruthy();
  });

  it("offers read aloud when the capability is available", () => {
    const actions = handlers();
    render(
      <MessageRows mode="light" messages={conversation} actions={actions} readAloudAvailable />
    );
    fireEvent.click(within(row("a2")).getByLabelText("Read aloud"));
    expect(within(row("a2")).getByLabelText("Stop reading")).toBeDefined();
  });

  it("truncates long user messages with a show-more control", () => {
    const long = "x".repeat(12_050);
    render(
      <MessageRows
        mode="light"
        messages={[{ id: "u-long", order: 1, role: "user", text: long, createdAt: 1 }]}
      />
    );
    expect(screen.getByText("Show more →")).toBeDefined();
    fireEvent.click(screen.getByText("Show more →"));
    expect(screen.getByText("Show less ↑")).toBeDefined();
  });

  it("renders no action buttons when no handlers are provided", () => {
    const { container } = render(<MessageRows mode="light" messages={conversation} />);
    expect(within(container).queryAllByText("Copy")).toHaveLength(0);
    expect(container.querySelector("[data-row-actions]")).toBeNull();
  });

  it("shows the harness inline notice under the newest answer only", () => {
    render(
      <MessageRows
        mode="light"
        messages={conversation}
        actions={handlers({ harnessInlineNotice: "Verified the build first." })}
      />
    );
    const notices = document.querySelectorAll('[data-role="harness-inline-notice"]');
    expect(notices).toHaveLength(1);
    expect(row("a2").contains(notices[0] ?? null)).toBe(true);
  });

  it("draws a failure system row from its title and summary, not its text", () => {
    render(
      <MessageRows
        mode="light"
        messages={[
          { ...base, id: "u1", order: 1, role: "user", text: "Hi" },
          {
            ...base,
            id: "s1",
            order: 2,
            role: "system",
            text: "boom",
            noticeKind: "run_failed",
            noticeArgs: {
              errorKind: "quota_exhausted",
              title: "Out of credits",
              summary: "Top up the account.",
              icon: "alert"
            }
          }
        ]}
        actions={handlers()}
      />
    );
    expect(row("s1").textContent).toContain("Out of credits — Top up the account.");
  });

  it("offers the runtime's remedy as a button and hands it to the host", () => {
    const onFailureRemedy = vi.fn();
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "s2",
            order: 1,
            role: "system",
            text: "Model not found: pick another",
            noticeKind: "run_failed",
            noticeArgs: { title: "Model not found", remedy: "pick_model" }
          },
          {
            ...base,
            id: "s3",
            order: 2,
            role: "system",
            text: "Rate limited: wait",
            noticeKind: "run_failed",
            noticeArgs: { title: "Rate limited", remedy: "reboot" }
          }
        ]}
        actions={{ ...handlers(), onFailureRemedy }}
      />
    );
    expect(within(row("s3")).queryByRole("button")).toBeNull();
    fireEvent.click(within(row("s2")).getByRole("button", { name: "Choose another model" }));
    expect(onFailureRemedy).toHaveBeenCalledWith("pick_model");
  });

  it("shows a context-window failure whole, with Choose another model and Continue", () => {
    const detail =
      "This model is loaded with a context of 4096 tokens; Mokun needs at least 16384 for a chat. Reload it with a larger context (LM Studio: Context Length) or choose another model.";
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "s9",
            order: 1,
            role: "system",
            text: `Model context too small: ${detail}`,
            noticeKind: "run_failed",
            noticeArgs: {
              errorKind: "context_window_too_small",
              title: "Model context too small",
              summary: detail,
              remedy: "pick_model",
              window: 4096,
              needed: 16384
            }
          }
        ]}
        actions={{ ...handlers(), onFailureRemedy: vi.fn(), onContinue: vi.fn(async () => {}) }}
      />
    );
    const shown = row("s9");
    expect(shown.textContent).toContain("Model context too small");
    expect(shown.textContent).toContain("or choose another model");
    expect(within(shown).getByRole("button", { name: "Choose another model" })).toBeTruthy();
    expect(within(shown).getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("puts Continue beside the fix of a failure notice while the generation can resume", async () => {
    const onContinue = vi.fn(async () => {});
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "s4",
            order: 1,
            role: "system",
            text: "Model not found: pick another",
            noticeKind: "run_failed",
            noticeArgs: { title: "Model not found", remedy: "pick_model" }
          }
        ]}
        actions={{ ...handlers(), onFailureRemedy: vi.fn(), onContinue }}
      />
    );
    const buttons = within(row("s4")).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Choose another model",
      "Continue"
    ]);
    fireEvent.click(buttons[1]!);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it("keeps the text of a failure a later answer followed, without its buttons", () => {
    const notice = {
      ...base,
      id: "s5",
      order: 1,
      role: "system",
      text: "Model not found: pick another",
      noticeKind: "run_failed",
      noticeArgs: { title: "Model not found", remedy: "pick_model" }
    };
    const actions = { ...handlers(), onFailureRemedy: vi.fn(), onContinue: vi.fn(async () => {}) };
    const { rerender } = render(<MessageRows mode="light" messages={[notice]} actions={actions} />);
    expect(within(row("s5")).getAllByRole("button")).toHaveLength(2);
    rerender(
      <MessageRows
        mode="light"
        messages={[notice, { ...base, id: "a9", order: 2, role: "assistant", text: "Done" }]}
        actions={actions}
      />
    );
    expect(row("s5").textContent).toContain("Model not found");
    expect(within(row("s5")).queryByRole("button")).toBeNull();
  });

  it("words the runtime's unreachable and sign-in notices as the runtime sent them", () => {
    const unreachable =
      "Nothing is listening at 127.0.0.1:1234, so the local model server is not running. Start it, then continue";
    const signIn =
      "Connector notes needs you to sign in again. Mokun did not open a browser; sign in from the Connectors page.";
    render(
      <MessageRows
        mode="light"
        messages={[
          {
            ...base,
            id: "s6",
            order: 1,
            role: "system",
            text: `Provider unreachable: ${unreachable}.`,
            noticeKind: "run_failed",
            noticeArgs: {
              title: "Provider unreachable",
              summary: `${unreachable}.`,
              icon: "offline"
            }
          },
          {
            ...base,
            id: "s7",
            order: 2,
            role: "system",
            text: signIn,
            noticeKind: "mcp_sign_in_required",
            noticeArgs: { server: "notes", reason: "not_signed_in" }
          }
        ]}
        actions={handlers()}
      />
    );
    expect(row("s6").textContent).toContain(unreachable);
    expect(row("s7").textContent).toBe(signIn);
  });
});
