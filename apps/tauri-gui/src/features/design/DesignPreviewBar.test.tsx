// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DesignPreviewUnit } from "../../domain/design-catalog.js";
import { DesignPreviewBar } from "./DesignPreviewBar.js";
import {
  deviceButtonText,
  deviceMenuEntries,
  overflowEntryMap,
  overflowMenuEntries,
  presentMenuEntries,
  designJobs,
  jobMenuEntries,
  exportMenuEntries,
  shareMenuEntries,
  zoomButtonText,
  zoomMenuEntries,
  variantMenuEntries,
  videoDurationEntries
} from "./design-preview-menus.js";
import { videoExportLine } from "../../domain/design-export.js";
import { UI_BARS } from "../../ui/actions/ui-bars.js";
import { CHROME_ROW } from "../chat/ChatCanvasPane.js";
import { chromeFieldStyle } from "../../ui/theme/chrome-field.js";
import { radii } from "../../ui/theme/tokens.js";

const units: DesignPreviewUnit[] = [
  {
    sessionId: "s1",
    unit: "artifacts/onboarding",
    modifiedAt: 2,
    pages: [
      {
        sessionId: "s1",
        ref: "artifacts/onboarding/a.html",
        absolutePath: "/x/a.html",
        title: "A · Calm",
        modifiedAt: 1
      },
      {
        sessionId: "s1",
        ref: "artifacts/onboarding/b.html",
        absolutePath: "/x/b.html",
        title: "B · Bold",
        modifiedAt: 2
      }
    ]
  },
  {
    sessionId: "s1",
    unit: "artifacts/deck",
    modifiedAt: 1,
    pages: [
      {
        sessionId: "s1",
        ref: "artifacts/deck/deck.html",
        absolutePath: "/x/deck.html",
        modifiedAt: 1
      }
    ]
  }
];

const labels = (entries: ReturnType<typeof variantMenuEntries>): string[] =>
  entries.flatMap((entry) => (entry.kind === "separator" ? ["—"] : [entry.label]));

function baseProps(overrides: Partial<Parameters<typeof DesignPreviewBar>[0]> = {}) {
  return {
    mode: "light" as const,
    pageMode: { value: "edit" as const, onChange: vi.fn() },
    variant: {
      text: "A · Calm",
      entries: variantMenuEntries({
        units,
        selectedPageId: "s1/artifacts/onboarding/a.html",
        onSelect: vi.fn(),
        onBoard: vi.fn()
      })
    },
    device: { value: "fit" as const, onChange: vi.fn(), applies: true },
    zoom: { text: "Fit", entries: zoomMenuEntries({ zoom: "fit", onZoom: vi.fn() }) },
    present: { onClick: vi.fn() },
    exportMenu: {
      busy: false,
      entries: exportMenuEntries({ formats: ["pdf", "html"], exporting: false, onExport: vi.fn() })
    },
    overflow: overflowEntryMap({ reload: vi.fn() }),
    ...overrides
  };
}

function renderBar(overrides: Partial<Parameters<typeof DesignPreviewBar>[0]> = {}) {
  const props = baseProps(overrides);
  render(<DesignPreviewBar {...props} />);
  return props;
}

describe("design preview menus", () => {
  it("lists every design's pages under its name, then the board", () => {
    const onSelect = vi.fn();
    const entries = variantMenuEntries({
      units,
      selectedPageId: "s1/artifacts/onboarding/a.html",
      onSelect,
      onBoard: vi.fn()
    });
    expect(labels(entries)).toEqual([
      "onboarding",
      "A · Calm",
      "B · Bold",
      "deck",
      "deck.html",
      "—",
      "Open the board"
    ]);
    const b = entries.find((entry) => entry.kind === "item" && entry.label === "B · Bold");
    if (b?.kind === "item") b.onSelect();
    expect(onSelect).toHaveBeenCalledWith("s1/artifacts/onboarding/b.html");
  });

  it("offers Blend with every other page, waiting while a run is going", () => {
    const onBlend = vi.fn();
    const input = {
      units,
      selectedPageId: "s1/artifacts/onboarding/a.html",
      onSelect: vi.fn(),
      onBlend
    };
    const entries = variantMenuEntries(input);
    expect(labels(entries).slice(-4)).toEqual(["—", "Combine with…", "B · Bold", "deck.html"]);
    const b = entries.find(
      (entry) => entry.kind === "item" && entry.id.startsWith("blend:s1/artifacts/onboarding/b")
    );
    if (b?.kind === "item") b.onSelect();
    expect(onBlend).toHaveBeenCalledWith("s1/artifacts/onboarding/b.html");
    const waiting = variantMenuEntries({ ...input, busy: true });
    const rows = waiting.filter((entry) => entry.kind === "item" && entry.id.startsWith("blend:"));
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.kind === "item" && row.disabled === true)).toBe(true);
    expect(
      labels(variantMenuEntries({ ...input, units: [units[0]!], selectedPageId: null }))
    ).not.toContain("Combine with…");
  });

  it("offers exactly the runtime's formats under Save as file, then the two ways to keep working", () => {
    const entries = shareMenuEntries({
      formats: ["pdf", "png"],
      exporting: false,
      onExport: vi.fn(),
      onToChat: vi.fn(),
      onToCode: vi.fn()
    });
    expect(labels(entries)).toEqual([
      "Save as file",
      "PDF",
      "Image (PNG)",
      "—",
      "Keep working in Mokun",
      "In a chat project…",
      "Have it built as an app…"
    ]);
  });

  it("lists files only under Export, each saying what it is for", () => {
    const entries = exportMenuEntries({
      formats: ["pdf", "png", "pptx", "html", "zip"],
      exporting: false,
      onExport: vi.fn()
    });
    const rows = entries.flatMap((entry) =>
      entry.kind === "item" ? [[entry.id, entry.tile?.subtitle]] : []
    );
    expect(rows).toEqual([
      ["export:pdf", "to print or send"],
      ["export:png", "as a picture"],
      ["export:pptx", "edit in PowerPoint"],
      ["export:html", "opens in any browser"],
      ["export:zip", "all files, for your web host"]
    ]);
    expect(entries.filter((entry) => entry.kind === "header")).toEqual([]);
    expect(UI_BARS["design.preview"].menus.export).toEqual(["file"]);
  });

  it("has the two ways to keep working as rows of More, under their heading", () => {
    const onToChat = vi.fn();
    renderBar({
      overflow: overflowEntryMap({ reload: vi.fn(), toChat: onToChat, toCode: vi.fn() })
    });
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByText("Keep working in Mokun")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Have it built as an app…" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "In a chat project…" }));
    expect(onToChat).toHaveBeenCalledOnce();
  });

  it("offers no hand-over while there is no design to hand over", () => {
    const rows = overflowEntryMap({ toChat: vi.fn(), toCode: vi.fn(), handOffLocked: true });
    expect([rows["design.toChat"], rows["design.toCode"]]).toMatchObject([
      { disabled: true },
      { disabled: true }
    ]);
  });

  it("leaves out a way to keep working that the client cannot offer", () => {
    const entries = shareMenuEntries({
      formats: ["pdf"],
      exporting: false,
      onExport: vi.fn(),
      onToChat: vi.fn()
    });
    expect(labels(entries)).toEqual([
      "Save as file",
      "PDF",
      "—",
      "Keep working in Mokun",
      "In a chat project…"
    ]);
    expect(
      labels(shareMenuEntries({ formats: ["pdf"], exporting: false, onExport: vi.fn() }))
    ).toEqual(["Save as file", "PDF"]);
  });

  it("groups recordings under Video and asks their length next", () => {
    const entries = shareMenuEntries({
      formats: ["mp4", "gif", "webm", "html"],
      exporting: false,
      onExport: vi.fn()
    });
    expect(labels(entries)).toEqual([
      "Save as file",
      "Single HTML file",
      "—",
      "Video",
      "Video (MP4)",
      "GIF",
      "Video (WebM)"
    ]);
    const onPick = vi.fn();
    const lengths = videoDurationEntries("gif", onPick);
    expect(labels(lengths)).toEqual([
      "GIF · length",
      "Auto (the page's own length)",
      "5 seconds",
      "10 seconds",
      "15 seconds",
      "30 seconds",
      "60 seconds"
    ]);
    const ten = lengths.find((entry) => entry.kind === "item" && entry.label === "10 seconds");
    if (ten?.kind === "item") ten.onSelect();
    expect(onPick).toHaveBeenCalledWith(10);
  });

  it("offers the canvas zoom under the devices when the runtime zooms", () => {
    const onZoom = vi.fn();
    expect(labels(deviceMenuEntries("fit", vi.fn()))).toEqual([
      "Fit window",
      "Phone",
      "Tablet",
      "Desktop"
    ]);
    const entries = deviceMenuEntries("phone", vi.fn(), { zoom: 0.75, onZoom });
    expect(labels(entries).slice(4)).toEqual([
      "—",
      "Zoom",
      "Zoom to fit",
      "50%",
      "75%",
      "100%",
      "150%",
      "200%"
    ]);
    const checked = entries.find(
      (entry) => entry.kind === "item" && entry.icon === "check" && entry.id.startsWith("zoom:")
    );
    expect(checked?.kind === "item" ? checked.label : null).toBe("75%");
    const twice = entries.find((entry) => entry.kind === "item" && entry.label === "200%");
    if (twice?.kind === "item") twice.onSelect();
    expect(onZoom).toHaveBeenCalledWith(2);
    expect(deviceButtonText("fit", 0.64)).toBe("Fit · 64%");
    expect(deviceButtonText("tablet")).toBe("Tablet");
    expect(zoomButtonText("fit", 0.64)).toBe("Fit · 64%");
    expect(zoomButtonText(1.5)).toBe("150%");
  });

  it("counts a recording's seconds, then says it encodes", () => {
    const run = { format: "mp4" as const, startedAt: 0, duration: 10 };
    expect(videoExportLine(run, 4_200)).toBe("Recording… 4 / 10 s");
    expect(videoExportLine(run, 11_000)).toBe("Encoding the video…");
    expect(videoExportLine({ format: "gif", startedAt: 0 }, 3_000)).toBe("Recording… 3 s");
    expect(videoExportLine({ format: "pdf", startedAt: 0 }, 3_000)).toBe(null);
  });

  it("words the jobs plainly and holds run-starting ones while a run is going", () => {
    const jobs = designJobs({ busy: true, improve: vi.fn() });
    expect(jobs.map((job) => [job.label, job.disabled])).toEqual([["Improve", true]]);
    expect(designJobs({ busy: false, improve: vi.fn() })[0]?.disabled).toBe(false);
  });

  it("keeps in the overflow only History, the library and Reload", () => {
    const entries = overflowMenuEntries({
      history: vi.fn(),
      addToLibrary: vi.fn(),
      reload: vi.fn()
    });
    expect(labels(entries)).toEqual(["History", "Add to your design systems", "Reload"]);
    expect(overflowMenuEntries({}).length).toBe(0);
  });
});

describe("jobs while an earlier version is shown", () => {
  it("keeps the jobs in the menu, disabled, with the reason first", () => {
    const entries = jobMenuEntries({
      busy: false,
      blocked: "Back to the current version first",
      improve: vi.fn()
    });
    expect(entries[0]).toMatchObject({
      kind: "header",
      label: "Back to the current version first"
    });
    const state = (id: string) => {
      const entry = entries.find((candidate) => candidate.kind === "item" && candidate.id === id);
      return entry?.kind === "item" ? entry.disabled : undefined;
    };
    expect(state("improve")).toBe(true);
  });

  it("waits for a library add on its way", () => {
    const entries = overflowMenuEntries({ addingToLibrary: true, addToLibrary: vi.fn() });
    expect(entries[0]).toMatchObject({ id: "add-to-library", disabled: true });
  });
});

describe("DesignPreviewBar", () => {
  it("steps a deck from the page field and disables the steps at its ends", () => {
    const onStep = vi.fn();
    const props = baseProps();
    const field = (canPrev: boolean, canNext: boolean, current: number) => (
      <DesignPreviewBar
        {...props}
        variant={{
          ...props.variant!,
          text: "Quarterly plan",
          onStep,
          trail: { kind: "deck", current, total: 4, canPrev, canNext }
        }}
      />
    );
    const view = render(field(false, true, 1));
    expect(screen.getByText("Slide 1 of 4")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Quarterly plan/ })).toBeTruthy();
    const previous = screen.getByRole("button", { name: /^Previous slide/ }) as HTMLButtonElement;
    expect(previous.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Next slide/ }));
    expect(onStep).toHaveBeenLastCalledWith(1);
    view.rerender(field(true, false, 4));
    expect(
      (screen.getByRole("button", { name: /^Next slide/ }) as HTMLButtonElement).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Previous slide/ }));
    expect(onStep).toHaveBeenLastCalledWith(-1);
  });

  it("shows a film's scene and time in the field, without buttons", () => {
    const props = baseProps();
    render(
      <DesignPreviewBar
        {...props}
        variant={{
          ...props.variant!,
          trail: { kind: "film", scene: { current: 2, total: 5 }, time: "0:03.2" }
        }}
      />
    );
    expect(screen.getByText("Scene 2 of 5 · 0:03.2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Previous slide/ })).toBeNull();
  });

  it("shows the labelled verbs, the variant menu, the device control and the zoom", () => {
    renderBar();
    expect(screen.getByRole("button", { name: "Present" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Comments/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Share/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Variant: A · Calm" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Device" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Zoom" })).toBeTruthy();
  });

  it("shows the fill toggle on the bar, not in the device menu", () => {
    const onToggle = vi.fn();
    expect(deviceMenuEntries("fit", vi.fn()).some((entry) => entry.id === "fill")).toBe(false);
    const first = render(
      <DesignPreviewBar {...baseProps()} fill={{ expanded: false, onToggle }} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Fill the window" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<DesignPreviewBar {...baseProps()} fill={{ expanded: true, onToggle }} />);
    expect(screen.getByRole("button", { pressed: true })).toBeTruthy();
  });

  it("picks a device on the bar and leaves it out for a fixed canvas", () => {
    const onChange = vi.fn();
    const first = render(
      <DesignPreviewBar {...baseProps()} device={{ value: "fit", onChange, applies: true }} />
    );
    fireEvent.click(screen.getByRole("radio", { name: "Phone" }));
    expect(onChange).toHaveBeenCalledWith("phone");
    first.unmount();
    renderBar({ device: { value: "fit", onChange, applies: false } });
    expect(screen.queryByRole("radiogroup", { name: "Device" })).toBeNull();
    expect(screen.getByRole("button", { name: "Zoom" })).toBeTruthy();
  });

  it("disables edit, present and export with the reason before there is a design", () => {
    const reason = "Available once the first page is written";
    renderBar({
      variant: null,
      device: null,
      zoom: null,
      present: null,
      exportMenu: null,
      lockReason: reason
    });
    for (const name of ["Export", reason]) {
      const button = screen.getAllByRole("button", { name })[0] as HTMLButtonElement;
      expect(button.disabled).toBe(true);
    }
    expect(screen.getByRole("button", { name: "Export" }).title).toBe(reason);
    const mode = screen.getByRole("radio", { name: "Try it" }) as HTMLButtonElement;
    expect([mode.disabled, mode.title]).toEqual([true, reason]);
    const phone = screen.getByRole("radio", { name: "Phone" }) as HTMLButtonElement;
    expect([phone.disabled, phone.title]).toEqual([true, reason]);
  });

  it("has no fill toggle where the preview cannot fill", () => {
    renderBar();
    expect(screen.queryByRole("button", { name: "Fill the window" })).toBeNull();
  });

  it("has a toolbar Undo that is disabled while there is nothing to undo", () => {
    const onUndo = vi.fn();
    const first = render(<DesignPreviewBar {...baseProps()} undo={{ onUndo, disabled: false }} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<DesignPreviewBar {...baseProps()} undo={{ onUndo, disabled: true }} />);
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps Undo, disabled, before a page is shown", () => {
    renderBar({ undo: null });
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens a page from the variant menu and a format from Export", () => {
    const onSelect = vi.fn();
    const onExport = vi.fn();
    renderBar({
      variant: {
        text: "A · Calm",
        entries: variantMenuEntries({ units, selectedPageId: null, onSelect })
      },
      exportMenu: {
        busy: false,
        entries: exportMenuEntries({ formats: ["pdf"], exporting: false, onExport })
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Variant: A · Calm" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "B · Bold" }));
    expect(onSelect).toHaveBeenCalledWith("s1/artifacts/onboarding/b.html");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "PDF" }));
    expect(onExport).toHaveBeenCalledWith("pdf");
  });

  it("shows the error, the new-version chip and a dismissable notice", () => {
    const onViewNewest = vi.fn();
    const onDismiss = vi.fn();
    const { unmount } = render(<span />);
    unmount();
    renderBar({ onViewNewest, notice: { text: "Saved", onDismiss } });
    fireEvent.click(screen.getByRole("button", { name: "New version ready · View" }));
    expect(onViewNewest).toHaveBeenCalled();
  });

  it("shows a failure until it is dismissed", () => {
    const onDismiss = vi.fn();
    renderBar({ error: { text: "Disk full", onDismiss } });
    expect(screen.getByRole("alert").textContent).toContain("Disk full");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it("asks Present for the page or every variant when there are several", () => {
    const picked: string[] = [];
    renderBar({
      present: {
        onClick: vi.fn(),
        menu: presentMenuEntries((scope) => picked.push(scope))
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "Present" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Present this page" }));
    fireEvent.click(screen.getByRole("button", { name: "Present" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Present all variants" }));
    expect(picked).toEqual(["page", "all"]);
  });

  it("waits with Export and names why while an earlier version is shown", () => {
    renderBar({
      exportMenu: {
        busy: false,
        disabledReason: "Back to the current version first",
        entries: exportMenuEntries({ formats: ["pdf"], exporting: false, onExport: vi.fn() })
      }
    });
    const button = screen.getByRole("button", { name: "Export" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe("Back to the current version first");
  });

  it("offers Cancel export while an export runs", () => {
    const entries = shareMenuEntries({
      formats: ["pdf"],
      exporting: true,
      onExport: vi.fn(),
      onCancel: vi.fn()
    });
    expect(labels(entries)).toEqual(["Cancel export", "—", "Save as file", "PDF"]);
    expect(
      shareMenuEntries({ formats: ["pdf"], exporting: false, onExport: vi.fn() })
    ).toHaveLength(2);
  });

  it("keeps Comments and History out of the overflow: they are the panel's tabs", () => {
    renderBar();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menuitem", { name: /Comments/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "History" })).toBeNull();
  });

  it("has a toolbar Redo that is disabled while there is nothing to redo", () => {
    const onRedo = vi.fn();
    const first = render(<DesignPreviewBar {...baseProps()} redo={{ onRedo, disabled: false }} />);
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(onRedo).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<DesignPreviewBar {...baseProps()} redo={{ onRedo, disabled: true }} />);
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("draws the bar and its page field with the browser pane header's metrics", () => {
    renderBar();
    const bar = screen.getByRole("toolbar");
    expect(bar.style.height).toBe(`${CHROME_ROW.height}px`);
    expect(bar.style.gap).toBe(`${CHROME_ROW.gap}px`);
    // The label is the button; the field around it carries the metrics and the trailing end.
    const label = screen.getByRole("button", { name: "Variant: A · Calm" });
    const field = label.parentElement!;
    const look = chromeFieldStyle("light");
    expect(field.style.height).toBe(`${look.height}px`);
    expect(field.style.borderRadius).toBe(`${radii.textField}px`);
    expect(field.style.flex).toContain("1");
    expect(label.textContent).toContain("A · Calm");
  });

  it("switches the mode from the segmented control and marks the current one", () => {
    const onChange = vi.fn();
    renderBar({ pageMode: { value: "comment", onChange } });
    expect(screen.getByRole("radio", { name: "Comment" }).getAttribute("aria-checked")).toBe(
      "true"
    );
    fireEvent.click(screen.getByRole("radio", { name: "Try it" }));
    expect(onChange).toHaveBeenCalledWith("operate");
  });

  it("leaves the modes without a page to act on disabled", () => {
    renderBar({ variant: null });
    expect((screen.getByRole("radio", { name: "Edit page" }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("toggles the page panel from the bar's last button, pressed while it is open", () => {
    const onToggle = vi.fn();
    const first = render(<DesignPreviewBar {...baseProps()} panel={{ shown: false, onToggle }} />);
    fireEvent.click(screen.getByRole("button", { name: "Show page panel" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    first.unmount();
    render(<DesignPreviewBar {...baseProps()} panel={{ shown: true, onToggle }} />);
    expect(
      screen.getByRole("button", { name: "Hide page panel" }).getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("keeps a deck's notes toggle in the overflow, not in the bar", () => {
    const onToggle = vi.fn();
    renderBar({ notes: { shown: false, onToggle } });
    expect(screen.queryByRole("button", { name: "Show notes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Show notes" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("shows a notice with its dismiss and no Undo of its own (the element's tag offers that)", () => {
    const onDismiss = vi.fn();
    render(<DesignPreviewBar {...baseProps()} notice={{ text: "Saved.", onDismiss }} />);
    const line = screen.getByText("Saved.").parentElement as HTMLElement;
    expect(within(line).getByText("Saved.")).toBeTruthy();
    expect(within(line).queryByRole("button", { name: "Undo" })).toBeNull();
    fireEvent.click(within(line).getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
