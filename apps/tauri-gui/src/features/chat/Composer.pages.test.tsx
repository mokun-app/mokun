// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readComposerCommands } from "../../domain/composer-commands.js";
import { Composer } from "./Composer.js";

const commands = readComposerCommands({
  commands: [
    { id: "hooks", label: "Hooks", opens: "hooks", control: true },
    { id: "context", label: "Context", opens: "context", control: true },
    { id: "compact", label: "Compact", control: true },
    { id: "later", label: "Later", opens: "someday" }
  ]
});

function show() {
  const onSend = vi.fn().mockResolvedValue({ ok: true, queued: false });
  const onOpenPage = vi.fn();
  render(
    <Composer
      mode="light"
      ready
      surface="code"
      generating={false}
      commands={commands}
      onSend={onSend}
      onCancel={async () => {}}
      onOpenPage={onOpenPage}
    />
  );
  const field = screen.getByLabelText<HTMLTextAreaElement>("Message");
  const type = (value: string) => fireEvent.change(field, { target: { value } });
  const enter = () => fireEvent.keyDown(field, { key: "Enter" });
  return { field, type, enter, onSend, onOpenPage };
}

describe("a command that opens a page", () => {
  it("opens it when picked or sent, and leaves nothing to send", () => {
    const { field, type, enter, onSend, onOpenPage } = show();
    type("/hoo");
    enter();
    expect(onOpenPage).toHaveBeenLastCalledWith("hooks");
    expect(field.value).toBe("");
    type("/hooks ");
    enter();
    expect(onOpenPage).toHaveBeenCalledTimes(2);
    expect(field.value).toBe("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("opens the composer's own context panel itself", () => {
    const { field, type, enter, onSend, onOpenPage } = show();
    type("/context");
    enter();
    expect(screen.getByRole("dialog", { name: "Context" })).toBeTruthy();
    expect(field.value).toBe("");
    expect(onOpenPage).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends a control typed in full with one Enter", () => {
    const { type, enter, onSend } = show();
    type("/compact");
    enter();
    expect(onSend).toHaveBeenCalledWith("/compact", expect.anything());
  });

  it("sends a text that goes on after the command, and one for a page it does not know", () => {
    const { type, enter, onSend, onOpenPage } = show();
    type("/hooks are slow, why?");
    enter();
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onOpenPage).not.toHaveBeenCalled();
    expect(commands[3]).not.toHaveProperty("opens");
  });
});
