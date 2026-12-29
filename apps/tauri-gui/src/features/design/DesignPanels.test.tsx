// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignPin } from "../../domain/design-catalog.js";
import type { DesignVersions, DesignVersionView } from "../../app/use-design-versions.js";
import { DesignCommentsPanel } from "./DesignCommentsPanel.js";
import { DesignHistoryBanner } from "./DesignHistoryBanner.js";
import { DesignVersionsPanel } from "./DesignVersionsPanel.js";

const anchor = {
  selector: "h1",
  label: "Heading",
  rect: { x: 0, y: 0, width: 1, height: 1 },
  viewport: { width: 1, height: 1 }
};
const pin = (id: string, extra: Partial<DesignPin> = {}): DesignPin => ({
  id,
  anchor,
  text: `Text ${id}`,
  author: "user",
  resolved: false,
  ...extra
});

const comments = (pins: DesignPin[], extra = {}) => (
  <DesignCommentsPanel
    mode="light"
    pins={pins}
    canSend
    sending={false}
    onResolve={vi.fn()}
    onReopen={vi.fn()}
    onRemove={vi.fn()}
    onSend={vi.fn()}
    onClose={vi.fn()}
    {...extra}
  />
);

describe("DesignCommentsPanel", () => {
  it("shows the tips card on the open tab while there is no pin", () => {
    render(comments([]));
    expect(screen.getByText("How to work with Mokun")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Open · 0" })).toBeTruthy();
  });

  it("reaches resolved pins on the done tab", () => {
    render(comments([pin("a", { resolved: true })]));
    expect(screen.queryByText("Text a")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Done · 1" }));
    expect(screen.getByText("Text a")).toBeTruthy();
    expect(screen.getByText("Done", { selector: "span" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reopen comment" })).toBeTruthy();
  });

  it("says nothing is done yet on an empty done tab", () => {
    render(comments([pin("a")]));
    fireEvent.click(screen.getByRole("radio", { name: "Done · 0" }));
    expect(screen.getByText("Nothing done yet")).toBeTruthy();
  });

  it("derives the chip from the pin and asks Mokun for an unsent note", () => {
    const onSendPin = vi.fn();
    render(
      comments([pin("a"), pin("b", { sentAt: "2026-01-01T10:00:00Z" })], {
        onSendPin
      })
    );
    expect(screen.getByText("Note")).toBeTruthy();
    expect(screen.getByText("Sent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask Mokun to change" }));
    expect(onSendPin).toHaveBeenCalledWith("a");
  });

  it("calls the newest send's pin 'working' while a run is in flight", () => {
    render(comments([pin("b", { sentAt: "2026-01-01T10:00:00Z" })], { working: true }));
    expect(screen.getByText("Mokun is working on this")).toBeTruthy();
  });

  it("gives every unsent note to Mokun from the footer", () => {
    const onSend = vi.fn();
    render(comments([pin("a"), pin("b"), pin("c", { sentAt: "t" })], { onSend }));
    fireEvent.click(screen.getByRole("button", { name: "Give 2 notes to Mokun" }));
    expect(onSend).toHaveBeenCalled();
  });

  it("has no footer when every note is sent", () => {
    render(comments([pin("a", { sentAt: "t" })]));
    expect(screen.queryByRole("button", { name: /to Mokun/ })).toBeNull();
  });

  it("closes comment mode from its header", () => {
    const onClose = vi.fn();
    render(comments([], { onClose }));
    fireEvent.click(screen.getByRole("button", { name: "Close comments" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("fills the page panel's tab with no header, close or width of its own", () => {
    render(comments([pin("a")], { embedded: true, onClose: undefined }));
    expect(screen.getByText("Text a")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close comments" })).toBeNull();
    const root = screen.getByRole("complementary", { name: "Comments" });
    expect(root.style.width).toBe("");
  });

  it("lists a detached pin as unattached and numbers only the attached ones", () => {
    render(comments([pin("a"), pin("b"), pin("c")], { detached: new Set(["a"]) }));
    expect(screen.getByText(/Heading · no longer on the page/)).toBeTruthy();
    expect(screen.getByLabelText("Pin 1")).toBeTruthy();
    expect(screen.getByLabelText("Pin 2")).toBeTruthy();
    expect(screen.queryByLabelText("Pin 3")).toBeNull();
  });

  it("shows when in the film a pin on a motion page was placed", () => {
    render(comments([pin("a", { at: 3.2, scene: "hook" }), pin("b", { at: 12 }), pin("c")]));
    expect(screen.getByText(/^0:03\.2 · hook · Heading/)).toBeTruthy();
    expect(screen.getByText(/^0:12\.0 · Heading/)).toBeTruthy();
    expect(screen.getAllByText(/^Heading$/)).toHaveLength(1);
  });

  it("dismisses its error", () => {
    const onDismissError = vi.fn();
    render(comments([pin("a")], { error: "Could not read the pins", onDismissError }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismissError).toHaveBeenCalled();
  });
});

const versions = (extra: Partial<DesignVersions> = {}): DesignVersions => ({
  open: true,
  versions: [],
  loading: false,
  restoring: false,
  shown: null,
  shownVersion: null,
  error: null,
  dismissError: vi.fn(),
  toggle: vi.fn(),
  close: vi.fn(),
  show: vi.fn(),
  showRun: vi.fn(),
  showCurrent: vi.fn(),
  restore: vi.fn(async () => undefined),
  ...extra
});

describe("DesignVersionsPanel", () => {
  const version = { runId: "r1", label: "make it calmer", startedAt: 1, snapshotPath: "/s" };

  it("says it is loading instead of 'no earlier version'", () => {
    const view = render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ loading: true })}
        formatTime={String}
      />
    );
    expect(view.getByText("Loading versions…")).toBeTruthy();
    expect(view.queryByText(/No earlier version/)).toBeNull();
    view.rerender(<DesignVersionsPanel mode="light" versions={versions()} formatTime={String} />);
    expect(view.getByText(/No earlier version/)).toBeTruthy();
  });

  it("fills the page panel's tab instead of floating as a card", () => {
    render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ versions: [version] })}
        formatTime={String}
        embedded
      />
    );
    const root = screen.getByRole("dialog", { name: "Versions" });
    expect(root.style.width).toBe("");
    expect(screen.getByText(/make it calmer/)).toBeTruthy();
  });

  it("leads a row with who changed the page and what they did, keeping its date, Show and Restore", () => {
    const rows: DesignVersionView[] = [
      { ...version, runId: "c", label: "make it calmer", by: "mokun", kind: "run" },
      { ...version, runId: "u1", label: "Edit", by: "user", kind: "edit", startedAt: 2 },
      { ...version, runId: "u2", label: "Tweaks", by: "user", kind: "tweak", startedAt: 3 },
      { ...version, runId: "u3", label: "Restore", by: "user", kind: "restore", startedAt: 4 },
      { ...version, runId: "u4", label: "Copy", by: "user", kind: "copy", startedAt: 5 },
      { ...version, runId: "old", label: "older runtime", startedAt: 6 }
    ];
    render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ versions: rows })}
        formatTime={(at) => `time ${at}`}
        embedded
      />
    );
    for (const line of [
      "Mokun · make it calmer",
      "You · Edit",
      "You · Controls",
      "You · Restored a version",
      "You · Copy",
      "Before: older runtime"
    ]) {
      expect(screen.getByText(line)).toBeTruthy();
    }
    expect(screen.getByText("time 4")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Show" })).toHaveLength(7);
    expect(screen.getAllByRole("button", { name: "Restore" })).toHaveLength(6);
  });

  it("lists where a copied page started after its earlier versions", () => {
    render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ versions: [version] })}
        formatTime={String}
        copiedFrom="Copied from your chat “Pitch Q4”"
      />
    );
    const rows = screen.getByRole("dialog", { name: "Versions" }).textContent ?? "";
    expect(rows.indexOf("make it calmer")).toBeLessThan(rows.indexOf("Copied from your chat"));
  });

  it("does not list the previous page's versions while reading", () => {
    render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ loading: true, versions: [version] })}
        formatTime={String}
      />
    );
    expect(screen.queryByText(/make it calmer/)).toBeNull();
  });

  it("waits with Restore while a restore is on its way", () => {
    render(
      <DesignVersionsPanel
        mode="light"
        versions={versions({ versions: [version], restoring: true })}
        formatTime={String}
      />
    );
    expect((screen.getByRole("button", { name: "Restore" }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("waits with the banner's Restore too", () => {
    render(
      <DesignHistoryBanner
        mode="light"
        label="x"
        when="today"
        restoring
        onRestore={vi.fn()}
        onBack={vi.fn()}
      />
    );
    expect((screen.getByRole("button", { name: "Restore" }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });
});
