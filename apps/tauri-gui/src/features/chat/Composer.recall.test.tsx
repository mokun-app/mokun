// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Composer, type ComposerProps } from "./Composer.js";

const message = (id: string, role: string, text: string, extra: object = {}) => ({
  id,
  role,
  text,
  order: Number(id),
  createdAt: Number(id),
  audience: "user",
  ...extra
});

function show(overrides: Partial<ComposerProps> = {}) {
  const fetchBody = vi.fn(async () => ({ text: "Sow the whole bed with clover" }));
  render(
    <Composer
      mode="light"
      ready
      generating={false}
      onSend={async () => ({ ok: true, queued: false })}
      onCancel={async () => {}}
      recall={{
        messages: [
          message("1", "user", "Sow the whole", { textDeferred: true }),
          message("2", "assistant", "Done."),
          message("3", "user", "Water the beans")
        ],
        fetchBody
      }}
      {...overrides}
    />
  );
  const field = screen.getByLabelText<HTMLTextAreaElement>("Message");
  const press = (key: string, extra: object = {}) => fireEvent.keyDown(field, { key, ...extra });
  return { field, press, fetchBody };
}

describe("Composer recall of sent messages", () => {
  it("steps back with ArrowUp, whole bodies included, and forward to the empty field", async () => {
    const { field, press } = show();
    press("ArrowUp");
    expect(field.value).toBe("Water the beans");
    expect(field.selectionStart).toBe(field.value.length);
    press("ArrowUp");
    await waitFor(() => expect(field.value).toBe("Sow the whole bed with clover"));
    press("ArrowDown");
    expect(field.value).toBe("Water the beans");
    press("ArrowDown");
    expect(field.value).toBe("");
  });

  it("leaves an edited text, a modified arrow and composition alone", () => {
    const { field, press } = show();
    press("ArrowUp", { shiftKey: true });
    press("ArrowUp", { altKey: true });
    press("ArrowUp", { isComposing: true });
    expect(field.value).toBe("");
    press("ArrowUp");
    fireEvent.change(field, { target: { value: "Water the beans twice" } });
    press("ArrowUp");
    expect(field.value).toBe("Water the beans twice");
  });

  it("does nothing while a question waits", () => {
    const { field, press } = show({ prompts: { permission: null, userInput: <p>Which bed?</p> } });
    press("ArrowUp");
    expect(field.value).toBe("");
  });
});
