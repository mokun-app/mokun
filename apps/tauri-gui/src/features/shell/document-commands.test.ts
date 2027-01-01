// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseModel, focusComposer, runEditCommand } from "./document-commands.js";

class FakeDataTransfer {
  private readonly items = new Map<string, string>();
  setData(type: string, value: string): void {
    this.items.set(type, value);
  }
  getData(type: string): string {
    return this.items.get(type) ?? "";
  }
}

class FakeClipboardEvent extends Event {
  readonly clipboardData: FakeDataTransfer | null;
  constructor(type: string, init: EventInit & { clipboardData?: FakeDataTransfer } = {}) {
    super(type, init);
    this.clipboardData = init.clipboardData ?? null;
  }
}

function focusedPage(): HTMLElement {
  const page = document.createElement("div");
  page.tabIndex = 0;
  page.dataset.editRouting = "events";
  document.body.append(page);
  page.focus();
  return page;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("runEditCommand on an event-routed element", () => {
  it("hands the clipboard text to the element as a paste event", async () => {
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    vi.stubGlobal("navigator", { clipboard: { readText: async () => "from the clipboard" } });
    const page = focusedPage();
    const seen: string[] = [];
    page.addEventListener("paste", (event) => {
      seen.push((event as FakeClipboardEvent).clipboardData?.getData("text/plain") ?? "");
    });
    runEditCommand("paste");
    await vi.waitFor(() => expect(seen).toEqual(["from the clipboard"]));
  });

  it("raises copy and cut on the element instead of running execCommand", () => {
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    const page = focusedPage();
    const exec = vi.fn(() => true);
    document.execCommand = exec;
    const seen: string[] = [];
    page.addEventListener("copy", () => seen.push("copy"));
    page.addEventListener("cut", () => seen.push("cut"));
    runEditCommand("copy");
    runEditCommand("cut");
    expect(seen).toEqual(["copy", "cut"]);
    expect(exec).not.toHaveBeenCalled();
  });

  it("still uses execCommand for every other element", () => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const exec = vi.fn(() => true);
    document.execCommand = exec;
    runEditCommand("copy");
    expect(exec).toHaveBeenCalledWith("copy");
  });
});

describe("composer commands", () => {
  it("finds the message field whatever language its label is in", () => {
    document.body.innerHTML =
      '<textarea class="cx-composer-input" aria-label="Nachricht"></textarea>';
    expect(focusComposer()).toBe(true);
    expect(document.activeElement).toBe(document.querySelector("textarea"));
  });

  it("opens the model picker and leaves an open one open", () => {
    document.body.innerHTML =
      '<button data-popover-trigger="model" aria-expanded="false"></button>';
    const chip = document.querySelector("button")!;
    const clicked = vi.fn(() => chip.setAttribute("aria-expanded", "true"));
    chip.addEventListener("click", clicked);
    chooseModel();
    chooseModel();
    expect(clicked).toHaveBeenCalledTimes(1);
  });
});
