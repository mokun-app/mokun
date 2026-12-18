// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AlertDialog } from "./AlertDialog.js";
import { Dialog, WINDOW_BACKDROP_ATTRIBUTE } from "./Dialog.js";
import { Button } from "./Button.js";
import { setUiPlatform } from "../ui-platform.js";
import { paletteFor } from "../theme/tokens.js";

describe("Dialog", () => {
  it("renders titled modal content with initial focus", () => {
    render(
      <Dialog mode="light" title="Settings" onClose={() => {}}>
        <p>body</p>
      </Dialog>
    );
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(dialog);
  });

  it("closes on Escape, overlay click, and the Close button — not content clicks", () => {
    const onClose = vi.fn();
    render(
      <Dialog mode="dark" title="Settings" onClose={onClose}>
        <p>body</p>
      </Dialog>
    );
    fireEvent.click(screen.getByText("body"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(screen.getByRole("dialog").parentElement as Element);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText("Close dialog"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("mounts its scrim on <body>, outside a masked transcript that would clip it", () => {
    const { container } = render(
      <div style={{ maskImage: "linear-gradient(transparent, black 21px)" }}>
        <Dialog mode="light" title="Changes" onClose={() => {}}>
          <p>diff</p>
        </Dialog>
      </div>
    );
    const scrim = screen.getByRole("dialog", { name: "Changes" }).parentElement;
    expect(scrim?.parentElement).toBe(document.body);
    expect(container.contains(scrim ?? null)).toBe(false);
  });

  it("marks its scrim as a window backdrop, so a translucent ground turns opaque under the blur", () => {
    render(
      <Dialog mode="light" title="Rename" onClose={() => {}}>
        <p>name</p>
      </Dialog>
    );
    const scrim = screen.getByRole("dialog", { name: "Rename" }).parentElement;
    expect(scrim?.hasAttribute(WINDOW_BACKDROP_ATTRIBUTE)).toBe(true);
    expect(scrim?.style.backdropFilter).toContain("blur(");
  });

  it("contains Tab inside the panel and restores focus on close", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "open";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { unmount } = render(
      <Dialog mode="light" title="Settings" onClose={() => {}}>
        <button type="button">inside</button>
      </Dialog>
    );
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(document.activeElement).toBe(dialog);

    const close = screen.getByLabelText("Close dialog");
    const inside = screen.getByText("inside").closest("button")!;
    inside.focus();
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", cancelable: true, bubbles: true })
    );
    // Last focusable wraps back to the first (the Close button).
    expect(document.activeElement).toBe(close);

    unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("renders the inspector-style heading and footer, and holds while not dismissible", () => {
    const onClose = vi.fn();
    render(
      <Dialog
        mode="light"
        title="Trust server?"
        subtitle="github"
        glyph="shield"
        dismissible={false}
        onClose={onClose}
        footer={<button type="button">Confirm</button>}
      >
        <p>body</p>
      </Dialog>
    );
    expect(screen.getByRole("heading", { name: "Trust server?" })).toBeDefined();
    expect(screen.getByText("github")).toBeDefined();
    expect(screen.getByRole("button", { name: "Confirm" })).toBeDefined();
    expect((screen.getByLabelText("Close dialog") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("AlertDialog", () => {
  it("focuses Cancel first, dismisses on Escape, and keeps in-flight actions inert", () => {
    const onDismiss = vi.fn();
    const onDelete = vi.fn();
    render(
      <AlertDialog
        mode="light"
        title="Delete?"
        message="Gone for good."
        onDismiss={onDismiss}
        actions={[
          { label: "Cancel", role: "cancel", onSelect: onDismiss },
          {
            label: "Deleting…",
            role: "destructive",
            actionId: "session.delete",
            disabled: true,
            onSelect: onDelete
          }
        ]}
      />
    );
    const alert = screen.getByRole("alertdialog", { name: "Delete?" });
    expect(alert.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Deleting…" }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("AlertDialog default action", () => {
  it("is the primary surface: accent fill with its own label color, never the line orange", () => {
    render(
      <AlertDialog
        mode="light"
        title="Start “Daily digest”?"
        onDismiss={() => {}}
        actions={[
          { label: "Cancel", role: "cancel", onSelect: () => {} },
          { label: "Start automation", role: "default", onSelect: () => {} }
        ]}
      />
    );
    const start = screen.getByRole("button", { name: "Start automation" });
    const palette = paletteFor("light");
    expect(start.style.background).toContain("linear-gradient");
    expect(start.style.color).not.toBe("");
    expect(start.style.backgroundColor).not.toBe(palette.accent);
    expect(start.style.paddingLeft).not.toBe("0px");
    // The label stays on one line in its 32 px button; the row wraps instead.
    expect(start.style.whiteSpace).toBe("nowrap");
  });
});

describe("Windows button order", () => {
  afterEach(() => setUiPlatform("macos"));

  const alertActions = (): Parameters<typeof AlertDialog>[0]["actions"] => [
    { label: "Cancel", role: "cancel", onSelect: () => {} },
    { label: "Keep", role: "default", onSelect: () => {} },
    { label: "Delete", role: "destructive", actionId: "session.delete", onSelect: () => {} }
  ];
  const labels = (): string[] =>
    screen.getAllByRole("button").map((button) => button.textContent ?? "");

  it("keeps cancel first in an alert on macOS", () => {
    render(
      <AlertDialog mode="light" title="Delete?" actions={alertActions()} onDismiss={() => {}} />
    );
    expect(labels()).toEqual(["Cancel", "Keep", "Delete"]);
  });

  it("puts the affirmative buttons first and Cancel last in an alert on Windows", () => {
    setUiPlatform("windows");
    render(
      <AlertDialog mode="light" title="Delete?" actions={alertActions()} onDismiss={() => {}} />
    );
    expect(labels()).toEqual(["Keep", "Delete", "Cancel"]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  });

  it("mirrors a footer made only of buttons on Windows and leaves a spaced one alone", () => {
    setUiPlatform("windows");
    const { rerender } = render(
      <Dialog
        mode="light"
        title="Rename"
        onClose={() => {}}
        footer={
          <>
            <Button mode="light">Cancel</Button>
            <Button mode="light" variant="primary">
              Save
            </Button>
          </>
        }
      >
        <p>body</p>
      </Dialog>
    );
    expect(labels().slice(-2)).toEqual(["Save", "Cancel"]);
    rerender(
      <Dialog
        mode="light"
        title="Rename"
        onClose={() => {}}
        footer={
          <>
            <Button mode="light">Block</Button>
            <span style={{ flex: 1 }} />
            <Button mode="light" variant="primary">
              Allow
            </Button>
          </>
        }
      >
        <p>body</p>
      </Dialog>
    );
    expect(labels().slice(-2)).toEqual(["Block", "Allow"]);
  });
});
