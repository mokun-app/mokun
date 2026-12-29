// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DesignPreviewAgentMessage } from "@mokun/runtime/design-preview-agent";
import { useState, type JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  designPageId,
  type DesignPreviewPage,
  type DesignPreviewUnit
} from "../domain/design-catalog.js";
import { compareShowsBoth } from "../features/design/DesignCompareView.js";
import { versionMenuEntries } from "../features/design/design-version-menus.js";
import { DesignSecondVersionDialog } from "../features/design/DesignSecondVersionDialog.js";
import { chooseDraft } from "../domain/design-draft.js";
import { withCompare, type DesignCompareInput } from "./design-compare-node.js";
import { useDesignCompareFrame } from "./use-design-compare-frame.js";
import { useDesignVariants, type DesignVariants } from "./use-design-variants.js";

const BASE = `mokun-design://localhost/${"c".repeat(32)}/`;

const page = (name: string, modifiedAt = 1): DesignPreviewPage => ({
  sessionId: "s1",
  ref: `artifacts/flyer/${name}.html`,
  absolutePath: `/x/${name}.html`,
  title: name,
  modifiedAt
});
const calm = page("Calm");
const bold = page("Bold", 2);

const port = () => ({
  stage: vi.fn(async (_c: string, _s: string, ref: string) => `${BASE}${ref}`),
  release: vi.fn(async () => undefined)
});

afterEach(cleanup);

let variants: DesignVariants;
const selected = vi.fn();
const request = vi.fn();

/** The preview with the two-versions state, as `use-design-preview` wires it. */
function Harness(props: {
  pages: DesignPreviewPage[];
  input?: Partial<DesignCompareInput>;
}): JSX.Element {
  const [selectedPageId, setSelected] = useState(designPageId(calm));
  const [framePort] = useState(port);
  const previews = {
    selectedPageId,
    newerAvailable: false,
    pageById: (id: string) => props.pages.find((entry) => designPageId(entry) === id),
    selectPage: (id: string) => {
      selected(id);
      setSelected(id);
    },
    followNewest: vi.fn()
  };
  variants = useDesignVariants(previews);
  const shown = withCompare(
    { previewBar: <p>bar</p>, pane: { status: null, path: "path", onEscape: () => false } },
    {
      theme: "light",
      previews,
      variants,
      port: framePort,
      connectionId: "c1",
      device: "fit",
      zoom: "fit",
      onZoomKey: vi.fn(),
      actions: { request },
      working: false,
      ...props.input
    }
  );
  return (
    <div>
      <button type="button">covered page</button>
      {shown.previewBar}
      {shown.pane.status}
    </div>
  );
}

const open = (): void => act(() => variants.compare(calm, designPageId(bold)));

describe("the compare view", () => {
  it("covers the preview with both pages and gives it back on Close", async () => {
    render(<Harness pages={[calm, bold]} />);
    open();
    expect(screen.queryByText("bar")).toBeNull();
    expect(screen.getByText("covered page").hasAttribute("inert")).toBe(true);
    const frames = (): Array<string | null> =>
      [...document.querySelectorAll("iframe")].map((frame) => frame.getAttribute("title"));
    await waitFor(() => expect(frames()).toEqual(["Calm", "Bold"]));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("bar")).toBeTruthy();
    expect(screen.getByText("covered page").hasAttribute("inert")).toBe(false);
  });

  it("goes on with the other page, and keeps the shown one on its own side", () => {
    selected.mockClear();
    render(<Harness pages={[calm, bold]} />);
    open();
    fireEvent.click(screen.getAllByRole("button", { name: "Continue with this one" })[1]!);
    expect(selected).toHaveBeenLastCalledWith(designPageId(bold));
    expect(screen.getByText("bar")).toBeTruthy();
  });

  it("combines through the usual confirmation and request, then closes", () => {
    request.mockClear();
    render(<Harness pages={[calm, bold]} />);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Combine these two" }));
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Combine" }));
    expect(request).toHaveBeenCalledWith(
      "blend",
      { sessionId: "s1", ref: calm.ref },
      { sessionId: "s1", ref: bold.ref }
    );
    expect(screen.getByText("bar")).toBeTruthy();
  });

  it("closes when the other page is gone", () => {
    const view = render(<Harness pages={[calm, bold]} />);
    open();
    view.rerender(<Harness pages={[calm]} />);
    expect(screen.getByText("bar")).toBeTruthy();
    view.rerender(<Harness pages={[calm, bold]} />);
    expect(screen.getByText("bar"), "a left pair stays closed").toBeTruthy();
  });

  it("shows one page with a switch only where two would be narrower than a phone", () => {
    expect(compareShowsBoth(null)).toBe(true);
    expect(compareShowsBoth(780)).toBe(true);
    expect(compareShowsBoth(779)).toBe(false);
  });
});

describe("one side of the compare view", () => {
  function side() {
    const framePort = port();
    const sync = {
      attach: vi.fn(),
      ready: vi.fn(),
      scrolled: vi.fn(),
      deck: vi.fn()
    };
    let frame!: ReturnType<typeof useDesignCompareFrame>;
    function Side(props: { modifiedAt: number }): JSX.Element {
      frame = useDesignCompareFrame({
        port: framePort,
        connectionId: "c1",
        page: { ...calm, modifiedAt: props.modifiedAt },
        side: "a",
        sync,
        onEscape: vi.fn(),
        onZoomKey: vi.fn()
      });
      return <p>{frame.error}</p>;
    }
    const view = render(<Side modifiedAt={1} />);
    const say = (message: DesignPreviewAgentMessage): void =>
      act(() => frame.onAgentMessage(message));
    const ready = (url: string): void =>
      say({
        type: "ready",
        url,
        title: "",
        scroll: { x: 0, y: 0 },
        viewport: { width: 1, height: 1 }
      });
    const reload = (): void => frame.reload();
    return { framePort, sync, say, ready, reload, src: () => frame.src, view, Side };
  }

  it("loads again when the file changes and only the new load is put in step", async () => {
    const at = side();
    await waitFor(() => expect(at.src()).toContain("r=0"));
    at.ready(at.src()!);
    at.view.rerender(<at.Side modifiedAt={2} />);
    await waitFor(() => expect(at.src()).toContain("r=1"));
    at.ready(`${BASE}${calm.ref}?r=0`);
    expect(at.sync.ready).toHaveBeenCalledTimes(1);
    at.ready(at.src()!);
    expect(at.sync.ready).toHaveBeenCalledTimes(2);
  });

  it("brings its page back after a link led elsewhere", async () => {
    const at = side();
    await waitFor(() => expect(at.src()).toContain("r=0"));
    at.ready(`${BASE}artifacts/flyer/elsewhere.html`);
    await waitFor(() => expect(at.src()).toContain("r=1"));
    expect(at.sync.ready).not.toHaveBeenCalled();
  });

  it("says why when the page cannot be staged", async () => {
    const at = side();
    await waitFor(() => expect(at.src()).toContain("r=0"));
    at.framePort.stage.mockRejectedValueOnce(new Error("no such page"));
    act(() => at.reload());
    await waitFor(() => expect(screen.getByText("no such page")).toBeTruthy());
  });
});

describe("asking for a second version", () => {
  const units = (pages: DesignPreviewPage[]): DesignPreviewUnit[] => [
    { unit: "artifacts/flyer", sessionId: "s1", pages } as DesignPreviewUnit
  ];
  const menu = (pages: DesignPreviewPage[], waits: string | null) =>
    versionMenuEntries({
      units: units(pages),
      selectedPageId: designPageId(calm),
      waits,
      onSecondVersion: vi.fn(),
      onCompare: vi.fn()
    });

  it("waits with its reason while a run goes, and compares at once with one other page", () => {
    const rows = menu([calm, bold], "Available when Mokun has finished");
    expect(rows.map((row) => row.id)).toEqual([
      "version",
      "version:waits",
      "second-version",
      "compare"
    ]);
    expect(rows.find((row) => row.id === "second-version")).toMatchObject({ disabled: true });
    expect(menu([calm], null).map((row) => row.id)).toEqual(["version", "second-version"]);
    expect(menu([calm, bold, page("Loud")], null).map((row) => row.id)).toContain("compare:header");
  });

  it("sends the axis, Layout unless chosen otherwise, with the own words", () => {
    const onCreate = vi.fn();
    render(<DesignSecondVersionDialog mode="light" onCreate={onCreate} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenLastCalledWith("layout", "");
    fireEvent.click(screen.getByRole("radio", { name: "Colors" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " calmer " } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenLastCalledWith("colors", "calmer");
  });

  it("keeps the shown page while the other one streams", () => {
    const drafts = [{ ref: "artifacts/flyer/Second.html" }];
    expect(chooseDraft(drafts, calm.ref)).toBe(drafts[0]);
    expect(chooseDraft(drafts, calm.ref, true)).toBeNull();
    expect(chooseDraft([{ ref: calm.ref }], calm.ref, true)).toEqual({ ref: calm.ref });
  });
});
