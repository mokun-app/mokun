// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readBrowserPagePrompt, type BrowserPagePrompt } from "../../domain/browser-page-prompt.js";
import { BrowserPromptOverlay } from "./BrowserPromptOverlay.js";

const geometry = {
  fitted: { left: 0, top: 0, width: 800, height: 600 },
  viewport: { width: 800, height: 600 }
};

function show(raw: Record<string, unknown>, canImportSignIns = false) {
  const prompt = readBrowserPagePrompt({
    id: "p1",
    site: "shop.test",
    ...raw
  }) as BrowserPagePrompt;
  const props = {
    onAnswer: vi.fn(),
    onChooseFiles: vi.fn(),
    onImportSignIns: vi.fn(),
    onOpenExternally: vi.fn()
  };
  render(
    <BrowserPromptOverlay
      mode="light"
      prompt={prompt}
      {...geometry}
      canImportSignIns={canImportSignIns}
      {...props}
    />
  );
  return props;
}

describe("BrowserPromptOverlay", () => {
  it("answers a prompt() dialog with the typed text, Escape cancels", () => {
    const props = show({
      kind: "dialog",
      dialog: "prompt",
      message: "Your name?",
      defaultValue: "Ada"
    });
    expect(screen.getByText("Your name?")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Answer" });
    fireEvent.change(field, { target: { value: "Grace" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(props.onAnswer).toHaveBeenLastCalledWith({ accept: true, value: "Grace" });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(props.onAnswer).toHaveBeenLastCalledWith({ accept: false });
  });

  it("offers the passkey fallbacks: import, own browser, OK", () => {
    const props = show({ kind: "passkey", operation: "sign_in" }, true);
    fireEvent.click(screen.getByRole("button", { name: "Import sign-in…" }));
    expect(props.onAnswer).toHaveBeenCalledWith({ accept: false });
    expect(props.onImportSignIns).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open in browser" }));
    expect(props.onOpenExternally).toHaveBeenCalled();
  });

  it("picks a dropdown option; disabled ones stay inert", () => {
    const props = show({
      kind: "select",
      selected: 0,
      options: [
        { label: "Germany", disabled: false },
        { label: "France", disabled: false },
        { label: "Mars", disabled: true }
      ],
      anchor: { x: 10, y: 10, width: 120, height: 20 }
    });
    fireEvent.click(screen.getByRole("option", { name: /Mars/ }));
    expect(props.onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: /France/ }));
    expect(props.onAnswer).toHaveBeenCalledWith({ accept: true, index: 1 });
  });

  it("hands a file chooser to the native picker", () => {
    const props = show({ kind: "file", multiple: true, accept: ".pdf" });
    expect(screen.getByText("The site accepts: .pdf")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose files…" }));
    expect(props.onChooseFiles).toHaveBeenCalled();
  });
});
