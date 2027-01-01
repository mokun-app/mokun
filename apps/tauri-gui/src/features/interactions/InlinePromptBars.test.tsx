// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PermissionInlineBar } from "./PermissionInlineBar.js";
import {
  answerPromptFromComposer,
  PERMISSION_ARM_DELAY_MS,
  PromptSurface
} from "./inline-prompt-chrome.js";
import { UserInputInlineBar } from "./UserInputInlineBar.js";
import { alwaysOption, pendingPermissionFixture } from "../../test/fixtures/permission-view.js";

const permission = pendingPermissionFixture({
  toolCallId: "c1",
  toolName: "shell_start",
  reason: "Needs approval",
  safetyWarning: "Destructive",
  presentation: { preview: "rm -rf /tmp/x" }
});

const rememberable = pendingPermissionFixture({
  toolCallId: "c2",
  reason: "npm test",
  presentation: {
    preview: "npm test",
    alwaysOptions: [
      alwaysOption(
        "prefix",
        "npm test",
        "Commands starting with npm test",
        "Always allow: npm test"
      )
    ]
  }
});

const choice = {
  id: "q1",
  kind: "choice" as const,
  question: "Pick one",
  options: [{ id: "o1", label: "One", description: "First" }],
  allowFreeform: true
};

/** Moves the clock the prompt reads for its arm delay. */
function clock(): { advance: (ms: number) => void } {
  let now = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  return { advance: (ms) => void (now += ms) };
}

function key(name: string, target: Element = document.body): void {
  fireEvent.keyDown(target, { key: name });
}

describe("PermissionInlineBar", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ignores Enter and A until the arm delay passed, but Escape always answers", () => {
    const time = clock();
    const onAllow = vi.fn();
    const onAllowAlways = vi.fn();
    const onDeny = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={rememberable}
        busy={false}
        error={null}
        onAllow={onAllow}
        onAllowAlways={onAllowAlways}
        onDeny={onDeny}
      />
    );
    time.advance(PERMISSION_ARM_DELAY_MS - 1);
    key("Enter");
    key("a");
    expect(onAllow).not.toHaveBeenCalled();
    expect(onAllowAlways).not.toHaveBeenCalled();
    key("Escape");
    expect(onDeny).toHaveBeenCalledTimes(1);
    time.advance(1);
    key("Enter");
    expect(onAllow).toHaveBeenCalledTimes(1);
  });

  it("renders the ask and dispatches verdicts", () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={permission}
        busy={false}
        error={null}
        onAllow={onAllow}
        onDeny={onDeny}
      />
    );
    expect(screen.getByRole("region", { name: "Permission for shell_start" })).toBeDefined();
    expect(screen.getByText("Run this command?")).toBeDefined();
    expect(screen.getByText("rm -rf /tmp/x")).toBeDefined();
    expect(screen.getByRole("note").textContent).toContain("Destructive");
    // Safety-flagged: never rememberable.
    expect(screen.queryByText("Always")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Allow once" }));
    expect(onAllow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("says why it asks beside the command, in the runtime's words", () => {
    const why = "Asked because the command reaches demo.example.";
    const card = (presentation: typeof rememberable.presentation) => (
      <PermissionInlineBar
        mode="light"
        prompt={{ ...rememberable, reason: "another text", presentation }}
        busy={false}
        error={null}
        onAllow={vi.fn()}
        onDeny={vi.fn()}
      />
    );
    const view = render(card({ ...rememberable.presentation, why }));
    expect(screen.getByText(why)).toBeDefined();
    view.rerender(card(rememberable.presentation));
    expect(screen.queryByText(why)).toBeNull();
    expect(screen.queryByText("another text")).toBeNull();
  });

  it("disables verdicts while busy and shows errors", () => {
    render(
      <PermissionInlineBar
        mode="dark"
        prompt={permission}
        busy={true}
        error="Denied earlier"
        onAllow={() => {}}
        onDeny={() => {}}
      />
    );
    expect((screen.getByRole("button", { name: "Working…" }) as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(screen.getByRole("alert").textContent).toContain("Denied earlier");
  });

  it("offers only Close for a hard refusal", () => {
    const onDeny = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={{
          ...permission,
          safetyLevel: "secret_write",
          presentation: { ...permission.presentation, title: "This action is blocked" }
        }}
        busy={false}
        error={null}
        onAllow={() => {}}
        onDeny={onDeny}
      />
    );
    expect(screen.getByText("This action is blocked")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Allow once" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("answers the Swift shortcuts — Enter allows, A remembers, Escape denies", () => {
    const time = clock();
    const onAllow = vi.fn();
    const onAllowAlways = vi.fn();
    const onDeny = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={rememberable}
        busy={false}
        error={null}
        onAllow={onAllow}
        onAllowAlways={onAllowAlways}
        onDeny={onDeny}
      />
    );
    expect(screen.getByRole("button", { name: "Always" }).getAttribute("title")).toBe(
      "Always allow: npm test"
    );
    time.advance(PERMISSION_ARM_DELAY_MS);
    key("Enter");
    key("a");
    key("Escape");
    expect(onAllow).toHaveBeenCalledTimes(1);
    expect(onAllowAlways).toHaveBeenCalledTimes(1);
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("answers no key while its surface is off screen, under any outer surface", () => {
    const time = clock();
    const answers = { onAllow: vi.fn(), onAllowAlways: vi.fn(), onDeny: vi.fn() };
    const view = (hidden: boolean) => (
      <PromptSurface hidden={hidden}>
        <PromptSurface hidden={false}>
          <PermissionInlineBar
            mode="light"
            prompt={rememberable}
            busy={false}
            error={null}
            {...answers}
          />
        </PromptSurface>
      </PromptSurface>
    );
    const { rerender } = render(view(true));
    time.advance(PERMISSION_ARM_DELAY_MS + 1);
    for (const name of ["Enter", "a", "Escape"]) key(name);
    for (const answer of Object.values(answers)) expect(answer).not.toHaveBeenCalled();
    rerender(view(false));
    time.advance(PERMISSION_ARM_DELAY_MS + 1);
    key("Escape");
    expect(answers.onDeny).toHaveBeenCalledOnce();
  });

  it("never approves from a text field, a focused button, or behind a modal", () => {
    const onAllow = vi.fn();
    const onAllowAlways = vi.fn();
    const onDeny = vi.fn();
    render(
      <>
        <textarea aria-label="Composer" />
        <button type="button">Other</button>
        <PermissionInlineBar
          mode="light"
          prompt={rememberable}
          busy={false}
          error={null}
          onAllow={onAllow}
          onAllowAlways={onAllowAlways}
          onDeny={onDeny}
        />
      </>
    );
    const composer = screen.getByLabelText("Composer");
    key("Enter", composer);
    key("a", composer);
    key("Escape", composer);
    key("Enter", screen.getByRole("button", { name: "Other" }));
    expect(onAllow).not.toHaveBeenCalled();
    expect(onAllowAlways).not.toHaveBeenCalled();
    expect(onDeny).not.toHaveBeenCalled();

    for (const [name, value] of [
      ["aria-modal", "true"],
      ["role", "menu"]
    ] as const) {
      const surface = document.createElement("div");
      surface.setAttribute(name, value);
      document.body.appendChild(surface);
      key("Escape");
      surface.remove();
    }
    expect(onDeny).not.toHaveBeenCalled();

    // Lowest priority: a document-level owner that consumed the key wins.
    const consume = (event: KeyboardEvent): void => event.preventDefault();
    document.addEventListener("keydown", consume);
    key("Escape");
    document.removeEventListener("keydown", consume);
    expect(onDeny).not.toHaveBeenCalled();
    key("Escape");
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("opens a menu of every scope when the runtime offered several, in its order", () => {
    const onAllowAlways = vi.fn();
    const time = clock();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={pendingPermissionFixture({
          toolName: "workspace_write",
          presentation: {
            title: "Write outside the project",
            subtitle: "/data/out",
            preview: "write /data/out/a.txt",
            alwaysOptions: [
              alwaysOption("path", "/data/out", "Anything inside /data/out"),
              alwaysOption("rule", "session-shell:x", "Install packages: for this chat only")
            ]
          }
        })}
        busy={false}
        error={null}
        onAllow={() => {}}
        onAllowAlways={onAllowAlways}
        onDeny={() => {}}
      />
    );
    time.advance(PERMISSION_ARM_DELAY_MS);
    key("a");
    expect(onAllowAlways).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Always" }));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([
      "Anything inside /data/out",
      "Install packages: for this chat only"
    ]);
    fireEvent.click(screen.getByText("Install packages: for this chat only"));
    expect(onAllowAlways).toHaveBeenCalledWith("rule");
  });

  it("ignores shortcuts while a verdict is in flight", () => {
    const onAllow = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={rememberable}
        busy={true}
        error={null}
        onAllow={onAllow}
        onDeny={() => {}}
      />
    );
    key("Enter");
    expect(onAllow).not.toHaveBeenCalled();
  });

  it("words a dry run's question as a simulation: two answers, never Always or a rule", () => {
    const onAllow = vi.fn();
    const onDeny = vi.fn();
    render(
      <PermissionInlineBar
        mode="light"
        prompt={pendingPermissionFixture({
          toolCallId: "c7",
          toolName: "mcp_mail_send",
          reason: "Send mail",
          dryRun: { hint: "reads" },
          presentation: {
            title: "Simulation: run Send mail for real?",
            subtitle: "It is a tool of a connected app; Mokun cannot tell what it changes."
          }
        })}
        busy={false}
        error={null}
        onAllow={onAllow}
        onAllowAlways={vi.fn()}
        onDeny={onDeny}
      />
    );
    expect(screen.getByText("Simulation: run Send mail for real?")).toBeDefined();
    expect(
      screen.getByText("It is a tool of a connected app; Mokun cannot tell what it changes.")
    ).toBeDefined();
    expect(screen.getByText("The connector says it only reads.")).toBeDefined();
    expect(screen.queryByText("Always")).toBeNull();
    expect(screen.queryByRole("button", { name: /Always/ })).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      expect.stringContaining("Skip"),
      expect.stringContaining("Run for real")
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Run for real/ }));
    expect(onAllow).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it("shows the runtime's browser description with the agent's reason below it", () => {
    render(
      <PermissionInlineBar
        mode="light"
        prompt={pendingPermissionFixture({
          toolCallId: "c9",
          toolName: "browser",
          reason: "Click button “Place order”\non shop.example.com/cart",
          purpose: "submit the order to test checkout",
          presentation: {
            title: "Allow this browser action?",
            subtitle: "Browser",
            preview: "Click button “Place order”\non shop.example.com/cart"
          }
        })}
        busy={false}
        error={null}
        onAllow={vi.fn()}
        onDeny={vi.fn()}
      />
    );
    expect(screen.getByText("Allow this browser action?")).toBeDefined();
    expect(screen.getByText(/Click button “Place order”/).textContent).toContain(
      "on shop.example.com/cart"
    );
    const agentLine = screen.getByText("Agent:").parentElement;
    expect(agentLine?.textContent).toBe("Agent: submit the order to test checkout");
    // Nothing to remember for a browser action.
    expect(screen.queryByText("Always")).toBeNull();
  });
});

describe("PermissionInlineBar with an MCP call's arguments", () => {
  it("reads the reason as prose and the arguments as labelled fields, code as a block", () => {
    const { container } = render(
      <PermissionInlineBar
        mode="light"
        prompt={pendingPermissionFixture({
          toolCallId: "c10",
          toolName: "mcp_garden_run_script",
          reason: "The connector does not say what this tool does.",
          presentation: {
            title: "Approval needed",
            subtitle: "Garden · Run Script",
            preview: "The connector does not say what this tool does.",
            sentence: "Runs a script in your garden planner.",
            fields: [
              { label: "Script", value: "beds <- 4\nprint(beds)", block: true, depth: 0 },
              { label: "Options", value: "", block: false, depth: 0 },
              { label: "Dry run", value: "No", hint: "Only check it", block: false, depth: 1 }
            ]
          }
        })}
        busy={false}
        error={null}
        onAllow={vi.fn()}
        onDeny={vi.fn()}
      />
    );
    expect(screen.getByText("Runs a script in your garden planner.").tagName).toBe("P");
    expect(screen.getByText("The connector does not say what this tool does.").tagName).toBe("P");
    expect(container.querySelector("pre")).toBeNull();
    const labels = [...container.querySelectorAll("dt")].map((node) => node.textContent);
    expect(labels).toEqual(["Script", "Options", "Dry run"]);
    const values = [...container.querySelectorAll("dd")].map((node) => node.textContent);
    expect(values).toEqual(["beds <- 4\nprint(beds)", "No"]);
    expect(screen.getByText("No").parentElement?.getAttribute("title")).toBe("Only check it");
  });
});

describe("UserInputInlineBar", () => {
  it("walks a questionnaire: a pick answers the step and moves on, back is off on the first step", () => {
    const onSubmit = vi.fn();
    const onBack = vi.fn();
    const walked = { ...choice, stepLabel: "1/2", walk: { isFirst: true, isLast: false } };
    render(
      <UserInputInlineBar
        mode="light"
        prompt={walked}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={onBack}
        onCancel={() => {}}
      />
    );
    expect(screen.getByText("1/2")).toBeDefined();
    const previous = screen.getByRole("button", { name: "Previous question" }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);
    const next = screen.getByRole("button", { name: "Next question" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Send every answer" })).toBeNull();
    fireEvent.click(screen.getByText("One"));
    expect(onSubmit).toHaveBeenCalledWith({ answer: "One", optionId: "o1" }, "next");
  });

  it("sends every answer from the last step and shows a revisited step's answer as chosen", () => {
    const onSubmit = vi.fn();
    const onBack = vi.fn();
    const last = {
      ...choice,
      stepLabel: "2/2",
      walk: { isFirst: false, isLast: true },
      answered: { answer: "One", optionId: "o1" }
    };
    render(
      <UserInputInlineBar
        mode="light"
        prompt={last}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={onBack}
        onCancel={() => {}}
      />
    );
    expect(
      (screen.getByRole("button", { name: "Next question" }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Previous question" }));
    expect(onBack).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByText("One"));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send every answer" }));
    expect(onSubmit).toHaveBeenCalledWith({ answer: "One", optionId: "o1" }, "submit");
  });

  it("submits option ids and freeform answers", () => {
    const onSubmit = vi.fn();
    render(
      <UserInputInlineBar
        mode="light"
        prompt={choice}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    fireEvent.click(screen.getByText("One"));
    expect(onSubmit).toHaveBeenCalledWith({ answer: "One", optionId: "o1" });
    const send = screen.getByRole("button", { name: "Send answer" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: "custom" } });
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledWith({ answer: "custom" });
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: " typed " } });
    fireEvent.keyDown(screen.getByLabelText("Answer"), { key: "Enter" });
    expect(onSubmit).toHaveBeenLastCalledWith({ answer: "typed" });
  });

  it("picks an option by its digit, also from the empty message field", () => {
    const time = clock();
    const onSubmit = vi.fn();
    render(
      <UserInputInlineBar
        mode="light"
        prompt={choice}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    expect(answerPromptFromComposer("1")).toBe(false);
    time.advance(PERMISSION_ARM_DELAY_MS);
    key("1");
    expect(answerPromptFromComposer("1")).toBe(true);
    expect(answerPromptFromComposer("a")).toBe(false);
    expect(onSubmit.mock.calls).toEqual([
      [{ answer: "One", optionId: "o1" }],
      [{ answer: "One", optionId: "o1" }]
    ]);
  });

  it("lists options vertically, one full-width row each", () => {
    render(
      <UserInputInlineBar
        mode="light"
        prompt={{
          ...choice,
          options: [
            { id: "o1", label: "One" },
            { id: "o2", label: "Two" }
          ]
        }}
        busy={false}
        error={null}
        onSubmit={() => {}}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    const list = screen.getByLabelText("Options");
    expect(list.style.flexDirection).toBe("column");
    expect(list.style.overflowX).toBe("");
    for (const button of list.querySelectorAll("button")) {
      expect(button.style.width).toBe("100%");
    }
  });

  it("ticks several options and sends them with the typed text in one answer", () => {
    const onSubmit = vi.fn();
    render(
      <UserInputInlineBar
        mode="light"
        prompt={{
          ...choice,
          options: [
            { id: "o1", label: "One" },
            { id: "o2", label: "Two" },
            { id: "o3", label: "Three" }
          ],
          multiSelect: true
        }}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    const send = screen.getByRole("button", { name: "Send answer" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Three/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /One/ }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: /One/ }).getAttribute("aria-checked")).toBe("true");
    expect(send.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText("Answer"), { target: { value: " and more " } });
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledWith({
      answer: "One, Three; and more",
      optionIds: ["o1", "o3"],
      customText: "and more"
    });
  });

  it("keeps the send button for a multi-select step without a typed answer", () => {
    const onSubmit = vi.fn();
    render(
      <UserInputInlineBar
        mode="light"
        prompt={{
          ...choice,
          allowFreeform: false,
          multiSelect: true,
          options: [
            { id: "o1", label: "One" },
            { id: "o2", label: "Two" }
          ]
        }}
        busy={false}
        error={null}
        onSubmit={onSubmit}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    expect(screen.queryByLabelText("Answer")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /Two/ }));
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    expect(onSubmit).toHaveBeenCalledWith({ answer: "Two", optionIds: ["o2"] });
  });

  it("renders consent commands whole in wrapped code blocks, footnote-like lines included", () => {
    const command = `node ./hooks/check.js ${"--flag ".repeat(40)}`.trim();
    const { container } = render(
      <UserInputInlineBar
        mode="light"
        prompt={{
          id: "q",
          kind: "choice",
          question: `Hook 1:\n\n\`\`\`\n${command}\n[^x]: not a footnote\n\`\`\``,
          options: [{ id: "approve", label: "Allow these hooks" }],
          allowFreeform: false
        }}
        busy={false}
        error={null}
        onSubmit={() => {}}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );
    const pre = container.querySelector("pre");
    expect(pre?.textContent).toContain(command);
    expect(pre?.textContent).toContain("[^x]: not a footnote");
    expect(pre?.style.whiteSpace).toBe("pre-wrap");
    expect(pre?.style.overflowX).toBe("visible");
    // Options sit outside the scrolling question region, so they stay reachable.
    const region = screen.getByLabelText("Question");
    expect(region.contains(screen.getByText("Allow these hooks"))).toBe(false);
    expect(screen.queryByLabelText("Answer")).toBeNull();
  });

  it("renders text prompts without options, shows the fallback hint, and cancels", () => {
    const onCancel = vi.fn();
    render(
      <UserInputInlineBar
        mode="light"
        prompt={{
          id: "q",
          kind: "other",
          question: "Pick a file",
          options: [],
          allowFreeform: false,
          fallbackHint: "File pickers are not available in this build."
        }}
        busy={false}
        error={null}
        onSubmit={() => {}}
        onBack={() => {}}
        onCancel={onCancel}
      />
    );
    expect(screen.queryByLabelText("Options")).toBeNull();
    expect(screen.getByText("File pickers are not available in this build.")).toBeDefined();
    expect(screen.getByLabelText("Answer")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
