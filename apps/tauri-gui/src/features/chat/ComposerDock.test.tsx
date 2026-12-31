// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Composer, type ComposerProps } from "./Composer.js";
import type { TodoItemView } from "../../domain/todo.js";
import { composerPrompts } from "../interactions/ComposerPromptCards.js";
import { alwaysOption, pendingPermissionFixture } from "../../test/fixtures/permission-view.js";

const permission = pendingPermissionFixture({
  reason: "npm test",
  presentation: {
    preview: "npm test",
    alwaysOptions: [alwaysOption("prefix", "npm test")]
  }
});

const question = {
  id: "q1",
  kind: "other" as const,
  question: "Which branch?",
  options: [],
  allowFreeform: true
};

const queued = {
  id: "i1",
  text: "then run lint",
  attachmentCount: 0,
  steerable: true,
  steerBlockedReason: null,
  steer: false,
  goal: false,
  queuedAt: 1
};

function prompts(overrides: Partial<Parameters<typeof composerPrompts>[0]> = {}) {
  return composerPrompts({
    mode: "light",
    permission: null,
    userInput: null,
    busy: false,
    error: null,
    onAllow: () => {},
    onAllowAlways: () => {},
    onDeny: () => {},
    onSubmitAnswer: () => {},
    onBackAnswer: () => {},
    onCancelInput: () => {},
    ...overrides
  });
}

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

const queueActions = {
  remove: async () => {},
  edit: async () => true,
  hold: () => () => {},
  steer: async () => ({ success: true })
};

describe("composer dock", () => {
  it("is absent when nothing waits", () => {
    render(<Composer {...props()} />);
    expect(document.querySelector("[data-composer-dock]")).toBeNull();
  });

  it("opens the permission ask in the dock and keeps the queue inside the card", () => {
    render(
      <Composer
        {...props({
          generating: true,
          prompts: prompts({ permission }),
          queue: [queued],
          queueActions
        })}
      />
    );
    const dock = document.querySelector("[data-composer-dock]") as HTMLElement;
    expect(dock.getAttribute("data-composer-dock")).toBe("permission");
    expect(screen.getByRole("region", { name: "Permission for shell_exec" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Queued 1" })).toBeNull();
    const queue = document.querySelector("[data-composer-queue]") as HTMLElement;
    expect(queue.closest(".cx-composer-card")).not.toBeNull();
    expect(queue.closest("[data-composer-dock]")).toBeNull();
    expect(within(queue).getByText("then run lint")).toBeDefined();
    expect(within(queue).getByRole("button", { name: "Send queued follow-up now" })).toBeDefined();
    // Deny leads, Allow is the primary action at the trailing edge.
    const verdicts = screen
      .getAllByRole("button")
      .map((button) => button.textContent ?? "")
      .filter((text) => /^(Deny|Always|Allow)/.test(text));
    expect(verdicts.map((text) => /^(Deny|Always|Allow)/.exec(text)?.[1])).toEqual([
      "Deny",
      "Always",
      "Allow"
    ]);
  });

  it("switches to a tab on click and back when a more urgent ask arrives", () => {
    const offline = { ready: false };
    const { rerender } = render(<Composer {...props(offline)} />);
    const dock = () => document.querySelector("[data-composer-dock]") as HTMLElement;
    expect(dock().getAttribute("data-composer-dock")).toBe("offline");
    rerender(<Composer {...props({ ...offline, prompts: prompts({ permission }) })} />);
    expect(dock().getAttribute("data-composer-dock")).toBe("permission");
    fireEvent.click(screen.getByRole("button", { name: "Not connected" }));
    expect(dock().getAttribute("data-composer-dock")).toBe("offline");
    expect(screen.getByRole("button", { name: "Approval" })).toBeDefined();
  });

  it("keeps an unsent answer when the dock shows another section meanwhile", () => {
    const { rerender } = render(
      <Composer {...props({ prompts: prompts({ userInput: question }) })} />
    );
    const answer = () => screen.getByLabelText("Answer") as HTMLInputElement;
    fireEvent.change(answer(), { target: { value: "release/2.0" } });
    rerender(<Composer {...props({ prompts: prompts({ userInput: question, permission }) })} />);
    // Still mounted, but hidden behind the permission ask.
    expect(answer().closest("[hidden]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Question" }));
    expect(answer().closest("[hidden]")).toBeNull();
    expect(answer().value).toBe("release/2.0");
  });

  it("gives the window shortcuts to the open section only", () => {
    const onDeny = vi.fn();
    const onCancelInput = vi.fn();
    render(
      <Composer
        {...props({
          prompts: prompts({ permission, userInput: question, onDeny, onCancelInput })
        })}
      />
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onDeny).toHaveBeenCalledTimes(1);
    expect(onCancelInput).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Question" }));
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onDeny).toHaveBeenCalledTimes(1);
    expect(onCancelInput).toHaveBeenCalledTimes(1);
  });

  it("collects composer errors into dismissible rows with a +N", async () => {
    const onDismissNotice = vi.fn();
    render(
      <Composer
        {...props({
          onSend: async () => ({ ok: false, queued: false, reason: "denied" }),
          notice: "Git push was refused",
          onDismissNotice
        })}
      />
    );
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "hi" } });
    fireEvent.click(screen.getByLabelText("Send"));
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
    // Send failure first, the git note behind "+1".
    expect(screen.getByRole("alert").textContent).toContain("denied");
    fireEvent.click(screen.getByRole("button", { name: "Show 1 more error" }));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[1]!);
    expect(onDismissNotice).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("[data-composer-dock]")).toBeNull();
  });

  it("shows the offline notice in the dock while the queue stays in the card", () => {
    render(
      <Composer {...props({ ready: false, generating: true, queue: [queued], queueActions })} />
    );
    expect(document.querySelector("[data-composer-dock]")?.getAttribute("data-composer-dock")).toBe(
      "offline"
    );
    expect(screen.getByRole("status").textContent).toContain("Sending is off");
    expect(document.querySelector(".cx-composer-card [data-composer-queue]")).not.toBeNull();
  });

  it("shows an unreachable provider after the offline notice, without a dismiss", () => {
    const note = "The provider is not reachable. Check its settings, then continue.";
    const { rerender } = render(<Composer {...props({ providerHealth: "degraded" })} />);
    expect(document.querySelector("[data-composer-dock]")).toBeNull();
    rerender(<Composer {...props({ providerHealth: "down" })} />);
    expect(screen.getByRole("status").textContent).toContain(note);
    expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
    rerender(<Composer {...props({ providerHealth: "down", ready: false })} />);
    expect(document.querySelector("[data-composer-dock]")?.getAttribute("data-composer-dock")).toBe(
      "offline"
    );
    fireEvent.click(screen.getByRole("button", { name: note }));
    expect(screen.getByRole("status").textContent).toContain(note);
    rerender(<Composer {...props({ providerHealth: "healthy" })} />);
    expect(document.querySelector("[data-composer-dock]")).toBeNull();
  });

  describe("plan", () => {
    const plan: TodoItemView[] = [
      { id: "a", content: "Write the draft", status: "completed" },
      { id: "b", content: "Review the draft", status: "in_progress" },
      { id: "c", content: "Publish", status: "pending" }
    ];
    const done: TodoItemView[] = [
      { id: "a", content: "Write the draft", status: "completed" },
      { id: "b", content: "Publish", status: "completed" }
    ];
    const line = () => screen.getByRole("button", { name: /done$/ });

    it("names what follows when the rail already shows the step in progress", () => {
      render(<Composer {...props({ todos: plan, railPlanItemId: "b" })} />);
      expect(screen.getByText("Next")).toBeDefined();
      expect(screen.getByText("Publish")).toBeDefined();
      expect(screen.queryByText("Review the draft")).toBeNull();
    });

    it("is one line with the counter and the step in progress, opening into the list", () => {
      render(<Composer {...props({ todos: plan })} />);
      expect(
        document.querySelector("[data-composer-dock]")?.getAttribute("data-composer-dock")
      ).toBe("plan");
      expect(line().getAttribute("aria-label")).toBe("1/3 done");
      expect(line().getAttribute("aria-expanded")).toBe("false");
      expect(screen.getByText("Review the draft")).toBeDefined();
      expect(screen.queryByText("Publish")).toBeNull();
      fireEvent.click(line());
      expect(line().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("Publish")).toBeDefined();
      expect(screen.getByText("Write the draft")).toBeDefined();
    });

    it("steps back to a header tab behind a question and returns when it is answered", () => {
      const { rerender } = render(
        <Composer {...props({ todos: plan, prompts: prompts({ userInput: question }) })} />
      );
      const dock = () => document.querySelector("[data-composer-dock]") as HTMLElement;
      expect(dock().getAttribute("data-composer-dock")).toBe("input");
      fireEvent.click(screen.getByRole("button", { name: "Tasks 1/3" }));
      expect(dock().getAttribute("data-composer-dock")).toBe("plan");
      rerender(<Composer {...props({ todos: plan })} />);
      expect(dock().getAttribute("data-composer-dock")).toBe("plan");
    });

    it("leaves with the next message once it is finished, and a new plan shows again", async () => {
      const { rerender } = render(<Composer {...props({ todos: done })} />);
      expect(line().getAttribute("aria-label")).toBe("2/2 done");
      fireEvent.change(screen.getByLabelText("Message"), { target: { value: "next" } });
      fireEvent.click(screen.getByLabelText("Send"));
      await waitFor(() => expect(document.querySelector("[data-composer-dock]")).toBeNull());
      rerender(<Composer {...props({ todos: [...done] })} />);
      expect(document.querySelector("[data-composer-dock]")).toBeNull();
      rerender(
        <Composer
          {...props({ todos: [...done, { id: "c", content: "More", status: "pending" }] })}
        />
      );
      expect(
        document.querySelector("[data-composer-dock]")?.getAttribute("data-composer-dock")
      ).toBe("plan");
    });
  });
});
