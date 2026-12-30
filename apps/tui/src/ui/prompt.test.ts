import type { TUI } from "@earendil-works/pi-tui";
import { describe, expect, it } from "vitest";

import { PromptBox } from "./prompt.js";
import { editorTheme } from "./theme.js";

const UP = "\u001b[A";
const DOWN = "\u001b[B";

function promptWith(...sent: string[]): PromptBox {
  const tui = { requestRender: () => {}, terminal: { rows: 40, columns: 60 } };
  const prompt = new PromptBox(tui as unknown as TUI, editorTheme, { paddingX: 0 });
  for (const text of sent) prompt.addToHistory(text);
  prompt.render(60);
  return prompt;
}

function press(prompt: PromptBox, ...keys: string[]): void {
  for (const key of keys) {
    prompt.handleInput(key);
    prompt.render(60);
  }
}

describe("text put in as a paste", () => {
  it("stands as one marker where it is long, and is sent whole", () => {
    const prompt = promptWith();
    const output = Array.from({ length: 60 }, (_, at) => `berth ${at + 1}`).join("\n");
    prompt.insertTextAtCursor("`npm test`:\n");
    prompt.paste(output);
    expect(prompt.getText()).toBe("`npm test`:\n[paste #1 +60 lines]");
    expect(prompt.getExpandedText()).toBe(`\`npm test\`:\n${output}`);
  });

  it("does not end where the text itself says a paste ends", () => {
    const prompt = promptWith();
    prompt.paste("north\u001b[201~\rsouth");
    expect(prompt.getText()).toBe("north\nsouth");
  });
});

describe("an earlier message in the prompt", () => {
  it("comes back with the cursor behind it", () => {
    const prompt = promptWith("first", "second");
    press(prompt, UP);
    expect([prompt.getText(), prompt.getCursor()]).toEqual(["second", { line: 0, col: 6 }]);
    press(prompt, "!");
    expect(prompt.getText()).toBe("second!");
  });

  it("gives way to the one before it, and comes back on the way down", () => {
    const prompt = promptWith("first", "second");
    press(prompt, UP, UP);
    expect([prompt.getText(), prompt.getCursor()]).toEqual(["first", { line: 0, col: 5 }]);
    press(prompt, DOWN);
    expect(prompt.getText()).toBe("second");
    press(prompt, DOWN);
    expect(prompt.getText()).toBe("");
  });

  it("is walked through line by line where it has several", () => {
    const prompt = promptWith("first", `one\n${"long ".repeat(20)}\nthree`);
    press(prompt, UP);
    expect(prompt.getCursor()).toEqual({ line: 2, col: 5 });
    press(prompt, UP);
    expect(prompt.getCursor().line).toBe(1);
    press(prompt, UP, UP, UP, UP);
    expect(prompt.getText()).toBe("first");
  });
});
