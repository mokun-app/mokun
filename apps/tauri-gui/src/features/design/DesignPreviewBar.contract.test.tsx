// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uiText } from "../../i18n/ui-text.js";
import { DesignPreviewBar, type DesignPreviewBarProps } from "./DesignPreviewBar.js";
import {
  deviceMenuEntries,
  overflowEntryMap,
  presentMenuEntries,
  shareMenuEntries
} from "./design-preview-menus.js";

interface ContractBar {
  start: string[];
  leading: string[];
  modes: string[];
  optional: string[];
  buttons: string[];
  primary: string;
  overflow: string[];
  cases: Array<{
    name: string;
    width: number | null;
    present: string[];
    expected: {
      visible: string[];
      folded: string[];
      iconsOnly: boolean;
      modesIconsOnly: boolean;
      compactPrimary: boolean;
    };
  }>;
}

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const bar = (
  JSON.parse(readFileSync(path.join(repo, "contracts/ui-actions.json"), "utf8")) as {
    bars: { "design.preview": ContractBar };
  }
).bars["design.preview"];

const noop = (): undefined => undefined;
const optional = new Set(bar.optional);

/** A button's accessible name per contract id (the notes toggle reads "Show notes" until pressed). */
const BUTTON_NAME: Record<string, RegExp> = {
  undo: /^Undo$/,
  redo: /^Redo$/,
  device: /^Device: /,
  "design.present": /^Present$/
};

/** A mode's accessible name per contract id. */
const MODE_NAME: Record<string, string> = {
  "design.mode.edit": "Edit page",
  "design.mode.comment": "Comment",
  "design.mode.operate": "Operate"
};

/** The first menu row a folded button leaves in "…". */
const FOLDED_ROW: Record<string, string> = {
  device: "cx-menu-device:fit",
  "design.present": "cx-menu-present-page"
};

const OVERFLOW_ROW: Record<string, string> = {
  notes: "cx-menu-verb:notes",
  addToLibrary: "cx-menu-add-to-library",
  "page.reload": "cx-menu-reload"
};

function barProps(present: readonly string[]): DesignPreviewBarProps {
  return {
    mode: "light",
    pageMode: { value: "edit", onChange: noop },
    variant: {
      text: "A · Calm",
      entries: [],
      ...(present.includes("drift")
        ? { outdated: { text: "Styles changed", title: "New colors" } }
        : {})
    },
    device: { text: "Fit", glyph: "grid-corners", entries: deviceMenuEntries("fit", noop) },
    undo: { onUndo: noop, disabled: false },
    redo: { onRedo: noop, disabled: false },
    present: { onClick: noop, menu: presentMenuEntries(noop) },
    share: {
      busy: false,
      entries: shareMenuEntries({ formats: ["pdf"], exporting: false, onExport: noop })
    },
    notes: present.includes("notes") ? { shown: false, onToggle: noop } : null,
    overflow: overflowEntryMap({
      reload: noop,
      ...(present.includes("addToLibrary") ? { addToLibrary: noop } : {})
    }),
    panel: { shown: false, onToggle: noop }
  };
}

function atWidth(width: number | null): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = noop;
      disconnect = noop;
    }
  );
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get: () => width ?? 0
  });
}

beforeEach(() => vi.stubGlobal("ResizeObserver", undefined));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
});

/** The visible words of a control: its text without the icon-font glyphs. */
function words(element: HTMLElement): string {
  return (element.textContent ?? "").replace(/[\uE000-\uF8FF]/g, "").trim();
}

/** The ids of the bar's buttons in document order, the start group and the view buttons. */
function barButtonOrder(): string[] {
  const names = screen
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "");
  return names.flatMap((name) => {
    const id = Object.keys(BUTTON_NAME).find((key) => BUTTON_NAME[key]!.test(name));
    return id ? [id] : [];
  });
}

function menuRowIds(): string[] {
  return screen.getAllByRole("menuitem").map((row) => row.id);
}

describe("the Design preview bar renders the contract", () => {
  it.each(bar.cases)("$name", (entry) => {
    atWidth(entry.width);
    render(<DesignPreviewBar {...barProps(entry.present)} />);
    expect(barButtonOrder()).toEqual([...bar.start, ...entry.expected.visible]);
    const primary = screen.getByRole("button", { name: /Share/ });
    expect(words(primary)).toBe(entry.expected.compactPrimary ? "" : "Share");
    for (const id of entry.expected.visible) {
      const button = screen.getAllByRole("button").find((b) => {
        return BUTTON_NAME[id]!.test(b.getAttribute("aria-label") ?? "");
      })!;
      expect(words(button) !== "").toBe(!entry.expected.iconsOnly);
    }
    for (const id of bar.modes) {
      const mode = screen.getByRole("radio", { name: MODE_NAME[id]! });
      expect(words(mode) !== "").toBe(!entry.expected.modesIconsOnly);
    }
    fireEvent.click(screen.getByRole("button", { name: uiText("design.bar.more") }));
    const expectedRows = [
      ...entry.expected.folded.map((id) => FOLDED_ROW[id]!),
      ...bar.overflow
        .filter((id) => !optional.has(id) || entry.present.includes(id))
        .map((id) => OVERFLOW_ROW[id]!)
    ];
    const rows = menuRowIds();
    const firstOfEach = rows.filter((id) => expectedRows.includes(id));
    expect(firstOfEach).toEqual(expectedRows);
  });

  it("orders the zones as the contract does: start, page field, modes, buttons, Share, more, toggles", () => {
    atWidth(1000);
    render(
      <DesignPreviewBar
        {...barProps([])}
        fill={{ expanded: false, onToggle: noop }}
        panel={{ shown: true, onToggle: noop }}
      />
    );
    const names = screen
      .getAllByRole("toolbar")[0]!
      .querySelectorAll<HTMLElement>("button, [role=radio]");
    const order = [...names].map((node) => node.getAttribute("aria-label") ?? node.title);
    const at = (pattern: RegExp): number => order.findIndex((name) => pattern.test(name));
    const sequence = [
      /^Undo$/,
      /^Redo$/,
      /^Variant: /,
      /^Edit page$/,
      /^Comment$/,
      /^Operate$/,
      /^Device: /,
      /^Present$/,
      /Share/,
      /^More$/,
      /^Fill the window$/,
      /^Hide page panel$/
    ].map(at);
    expect(sequence.every((index) => index >= 0)).toBe(true);
    expect(sequence).toEqual([...sequence].sort((a, b) => a - b));
    expect(
      screen.getByRole("button", { name: "Hide page panel" }).getAttribute("aria-pressed")
    ).toBe("true");
  });

  it("has no Controls button: the page's controls live in the page panel", () => {
    atWidth(1000);
    render(<DesignPreviewBar {...barProps([])} />);
    expect(screen.queryByRole("button", { name: "Controls" })).toBeNull();
    expect(bar.buttons).not.toContain("design.controls");
  });

  it("keeps the contract's overflow order after the folded rows", () => {
    atWidth(900);
    render(<DesignPreviewBar {...barProps(["notes", "addToLibrary"])} />);
    fireEvent.click(screen.getByRole("button", { name: uiText("design.bar.more") }));
    expect(menuRowIds()).toEqual(bar.overflow.map((id) => OVERFLOW_ROW[id]!));
  });

  it("leads with the provenance chip after the variant, where the contract lists it", () => {
    atWidth(900);
    expect(bar.leading).toEqual(["variant", "drift", "provenance"]);
    const onOpen = vi.fn();
    const view = {
      text: "From your chat “Pitch Q4”",
      route: { kind: "chat", projectId: "p", sessionId: "s" } as const,
      state: "from" as const
    };
    render(<DesignPreviewBar {...barProps(["provenance"])} provenance={{ view, onOpen }} />);
    const names = screen
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? "");
    const chip = names.indexOf(view.text);
    expect(chip).toBeGreaterThan(names.findIndex((name) => name.startsWith("Variant")));
    expect(chip).toBeLessThan(names.findIndex((name) => /^Device/.test(name)));
    fireEvent.click(screen.getByRole("button", { name: view.text }));
    expect(onOpen).toHaveBeenCalledWith(view.route);
  });

  it("offers Disconnect in a menu beside a copy's chip, and View on the newer-version chip", () => {
    atWidth(900);
    const onOpen = vi.fn();
    const onDisconnect = vi.fn();
    const view = {
      text: "Newer version in “Pitch Q4” · View",
      route: { kind: "chat", projectId: "p", sessionId: "s" } as const,
      state: "newer" as const
    };
    render(
      <DesignPreviewBar {...barProps(["provenance"])} provenance={{ view, onOpen, onDisconnect }} />
    );
    fireEvent.click(screen.getByRole("button", { name: view.text }));
    expect(onOpen).toHaveBeenCalledWith(view.route);
    fireEvent.click(
      screen.getByRole("button", { name: uiText("designFolders.provenance.options") })
    );
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: uiText("designFolders.provenance.disconnect") })
    );
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  it("shows a source that is gone as words, not as a button", () => {
    atWidth(900);
    const view = {
      text: "From your chat “Pitch Q4” (no longer available)",
      route: null,
      state: "gone" as const
    };
    render(<DesignPreviewBar {...barProps([])} provenance={{ view, onOpen: noop }} />);
    expect(screen.getByTitle(view.text)).toBeTruthy();
    expect(screen.queryByRole("button", { name: view.text })).toBeNull();
  });

  it("names the primary as the contract does", () => {
    expect(bar.primary).toBe("design.share");
  });
});
