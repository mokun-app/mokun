// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../../application/chat-store.js";
import { readDesignPreviews } from "../../domain/design-catalog.js";
import { useCanvasPageReview } from "../../app/use-canvas-page-review.js";
import type { PageKind } from "../../ui/actions/ui-page-kinds.js";
import type { OpenInDesignPort } from "./OpenInDesignPanel.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import type { CanvasReview } from "../../app/use-canvas-page-review.js";
import { ChatCanvasPane, type CanvasOpenInDesign } from "./ChatCanvasPane.js";
import { closeReviewLayer } from "./CanvasReviewParts.js";

const PAGE = "artifacts/site/index.html";
const OPEN_IN_DESIGN: CanvasOpenInDesign = {
  port: {
    folders: [],
    open: vi.fn(),
    openExisting: vi.fn(),
    createFolder: vi.fn()
  } as unknown as OpenInDesignPort,
  target: { workspace: true, seedPage: "x.html", pageName: "x.html" }
};
const PICKED = {
  type: "picked",
  purpose: "edit",
  element: {
    tag: "h1",
    text: "Hello",
    classes: [],
    attributes: {},
    textTruncated: false,
    html: "<h1>Hello</h1>",
    htmlTruncated: false,
    rect: { x: 1, y: 2, width: 30, height: 20 },
    viewport: { width: 100, height: 100 },
    shadow: false,
    path: [{ tag: "h1", nthOfType: 1, ofType: 1 }]
  },
  selector: "h1",
  label: "Heading · Hello"
};

function fakeStore(versions: unknown[] = []) {
  const calls: Array<{ method: string; params: unknown }> = [];
  const executeRaw = vi.fn(async (method: string, params?: unknown) => {
    calls.push({ method, params });
    const result =
      method === "listDesignPageVersions"
        ? { success: true, versions }
        : method === "designPageHistory"
          ? {
              success: true,
              changes: [{ id: "r9", source: "model", kind: "run", label: "Bolder", startedAt: 1 }],
              redo: [],
              busy: false,
              intact: true
            }
          : method === "undoDesignPage"
            ? { success: true, modifiedAtMs: 123 }
            : method === "listArtifactComments" || method === "updateArtifactComments"
              ? {
                  success: true,
                  revision: 1,
                  comments: [
                    {
                      id: "p1",
                      text: "Shorter",
                      anchor: {
                        selector: "h1",
                        label: "Heading · Hello",
                        rect: PICKED.element.rect,
                        viewport: PICKED.element.viewport
                      }
                    }
                  ],
                  send: { ids: ["p1"] }
                }
              : { success: true };
    return { kind: "ok" as const, id: "1", result };
  });
  return { store: { executeRaw } as unknown as ChatStore, calls };
}

function Harness(props: {
  store: ChatStore;
  offered: boolean;
  loader: ArtifactPreviewLoader;
  kind?: PageKind;
  page?: string;
  design?: boolean;
}) {
  const page = props.page ?? PAGE;
  const kind = props.kind ?? "chat.page";
  const review = useCanvasPageReview({
    chatStore: props.store,
    sessionId: "s1",
    facts: { ref: page, kind, modifiedAtMs: 5 },
    units: readDesignPreviews({
      units: [
        {
          sessionId: "s1",
          unit: "artifacts/site",
          pages: [
            {
              ref: PAGE,
              absolutePath: `/c/${PAGE}`,
              ...(props.offered ? { medium: "deck" } : {})
            }
          ]
        }
      ]
    }),
    revision: 1,
    filesRevision: 0,
    generating: false,
    drafting: false,
    adoptReference: () => ({ ok: true }),
    visible: true
  });
  return (
    <ChatCanvasPane
      mode="light"
      sessionId="s1"
      relativePath={page}
      loader={props.loader}
      review={review}
      pageKind={kind}
      openInDesign={props.design ? OPEN_IN_DESIGN : undefined}
      onClose={() => {}}
    />
  );
}

async function setup(
  options: {
    offered?: boolean;
    versions?: unknown[];
    kind?: PageKind;
    page?: string;
    design?: boolean;
  } = {}
) {
  const fake = fakeStore(options.versions);
  const loader: ArtifactPreviewLoader = {
    prepare: vi.fn(),
    read: vi.fn(),
    close: vi.fn(),
    pages: {
      connectionId: "c1",
      frame: {
        stage: vi.fn(async () => "mokun-design://localhost/tok/artifacts/site/index.html"),
        release: vi.fn(async () => undefined)
      }
    }
  };
  render(
    <Harness
      store={fake.store}
      offered={options.offered ?? true}
      loader={loader}
      {...(options.kind ? { kind: options.kind } : {})}
      design={options.design ?? false}
      {...(options.page ? { page: options.page } : {})}
    />
  );
  const page = await waitFor(() => {
    const found = document.querySelector("iframe");
    expect(found).not.toBeNull();
    return found!;
  });
  return { ...fake, page };
}

function agentSays(frame: HTMLIFrameElement, message: Record<string, unknown>): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { mokunDesignPreview: message },
        source: frame.contentWindow
      })
    );
  });
}

describe("Canvas page: comments", () => {
  it("picks an element in comment mode and notes the comment through the runtime, sending nothing", async () => {
    const { page, calls } = await setup();
    const post = vi.spyOn(page.contentWindow!, "postMessage");
    fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    expect(post).toHaveBeenCalledWith(
      { mokunDesignPreviewHost: { type: "setMode", mode: "edit" } },
      "*"
    );
    agentSays(page, PICKED);
    const bar = await screen.findByRole("toolbar", { name: "Selected: Hello" });
    // The comment tool opens the bar's Comment popover directly.
    const field = within(bar).getByLabelText("Comment text");
    fireEvent.change(field, { target: { value: "Shorter" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(calls.some((call) => call.method === "updateArtifactComments")).toBe(true)
    );
    expect(calls.some((call) => call.method === "sendArtifactComments")).toBe(false);
    const add = calls.find((call) => call.method === "updateArtifactComments");
    expect(add?.params).toMatchObject({
      sessionId: "s1",
      path: PAGE,
      ops: [{ op: "add", text: "Shorter", anchor: { selector: "h1" } }]
    });
  });

  it("offers no comment controls without a review", async () => {
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={PAGE}
        loader={{
          prepare: vi.fn(),
          read: vi.fn(),
          close: vi.fn(),
          pages: {
            connectionId: "c1",
            frame: {
              stage: vi.fn(async () => "mokun-design://localhost/t/x"),
              release: vi.fn(async () => undefined)
            }
          }
        }}
        onClose={() => {}}
      />
    );
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    expect(screen.queryByRole("button", { name: /^Comment/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu");
    for (const name of [/^History/, /^Undo/, /improve/i]) {
      expect(within(menu).queryByRole("menuitem", { name })).toBeNull();
    }
  });
});

describe("Canvas page: the selection card", () => {
  it("shows the selection bar for a picked text: size, the quick-edit sentence and the Comment popover", async () => {
    const { page } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    agentSays(page, { ...PICKED, style: { text: "Hello", style: { "font-size": "32px" } } });
    const bar = await screen.findByRole("toolbar", { name: "Selected: Hello" });
    expect(within(bar).getByLabelText("Font size")).toBeDefined();
    expect(within(bar).getByRole("button", { name: "Larger" })).toBeDefined();
    expect(within(bar).getByLabelText("Mokun: what should change?")).toBeDefined();
    expect(within(bar).getByLabelText("Comment text")).toBeDefined();
  });
});

describe("Canvas page: improve and versions", () => {
  it("asks the page's chat to improve the page from the More menu", async () => {
    const { calls } = await setup();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /improve/i }));
    await waitFor(() => expect(calls.some((c) => c.method === "requestDesignAction")).toBe(true));
    expect(calls.find((c) => c.method === "requestDesignAction")?.params).toMatchObject({
      kind: "improve",
      ref: PAGE
    });
  });

  it("offers no request for a page the listing does not name for design work", async () => {
    await setup({ offered: false });
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: /improve/i })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "History" })).toBeDefined();
  });

  it("shows an earlier version in the frame, waits on the page's own verbs, and returns to the current page", async () => {
    await setup({
      versions: [
        { runId: "r2", label: "make it calmer", startedAt: 2, snapshotPath: "/c/r2/a.html" }
      ]
    });
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "History" }));
    const panel = await screen.findByRole("dialog", { name: "Versions" });
    fireEvent.click(
      await within(panel)
        .findByRole("button", { name: "Show" }, { timeout: 2000 })
        .catch(() => within(panel).getAllByRole("button", { name: "Show" })[1]!)
    );
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).toContain("version=r2")
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Back to the current version first"
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back to current" }));
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).not.toContain("version=")
    );
  });
});

describe("Canvas page: a code session's mockup", () => {
  const MOCKUP = "@fs/Users/me/repo/.mokun/mockups/home/index.html";

  it("offers Comment, History, Undo and Redo, and routes Improve to Design", async () => {
    const { calls } = await setup({ kind: "code.mockup", page: MOCKUP, design: true });
    expect(screen.getByRole("button", { name: /^Comment/ })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "History" })).toBeDefined();
    expect(within(menu).getByRole("menuitem", { name: /^Undo/ })).toBeDefined();
    expect(within(menu).getByRole("menuitem", { name: /^Redo/ })).toBeDefined();
    // The runtime's Improve names the chat's tools: the kind routes it to Design instead.
    expect(within(menu).queryByRole("menuitem", { name: "Improve" })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Improve in Design" })).toBeDefined();
    await waitFor(() => expect(calls.some((c) => c.method === "listArtifactComments")).toBe(true));
    expect(calls.find((c) => c.method === "listArtifactComments")?.params).toEqual({
      sessionId: "s1",
      path: MOCKUP
    });
    await waitFor(() =>
      expect(calls.find((c) => c.method === "designPageHistory")?.params).toEqual({ ref: MOCKUP })
    );
  });
});

describe("Canvas page: another page of the repo", () => {
  const REPO = "@fs/Users/me/repo/docs/guide.html";

  it("has no comments, history or undo; the routes to Design stand in", async () => {
    const { calls } = await setup({ kind: "repo.page", page: REPO, design: true });
    expect(screen.queryByRole("button", { name: /^Comment/ })).toBeNull();
    // Open in Design is the primary; the route of Improve is the one row beside it.
    expect(screen.getByRole("button", { name: "Open in Design" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu");
    for (const name of [/^History/, /^Undo/, /^Redo/, /^Improve$/, /^Open in Design/]) {
      expect(within(menu).queryByRole("menuitem", { name })).toBeNull();
    }
    expect(within(menu).getAllByRole("menuitem", { name: "Improve in Design" })).toHaveLength(1);
    expect(calls.some((c) => c.method === "listArtifactComments")).toBe(false);
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", metaKey: true });
    expect(
      calls.some((c) => c.method === "designPageHistory" || c.method === "undoDesignPage")
    ).toBe(false);
  });
});

describe("Canvas page: undo and redo", () => {
  it("offers Undo and Redo in the More menu, disabled where the history has nothing to give", async () => {
    await setup();
    await waitFor(() => expect(screen.getByRole("button", { name: "More" })).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("menu");
    await waitFor(() =>
      expect(
        (within(menu).getByRole("menuitem", { name: /^Undo/ }) as HTMLButtonElement).getAttribute(
          "aria-disabled"
        )
      ).not.toBe("true")
    );
    expect(
      within(menu).getByRole("menuitem", { name: /^Redo/ }).getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("undoes the newest change from the menu or with the chord, and loads the page again", async () => {
    const { calls, page } = await setup();
    await waitFor(() => expect(calls.some((c) => c.method === "designPageHistory")).toBe(true));
    await act(async () => {
      await Promise.resolve();
    });
    const before = page.getAttribute("src");
    fireEvent.keyDown(window, { key: "z", code: "KeyZ", metaKey: true });
    await waitFor(() => expect(calls.some((c) => c.method === "undoDesignPage")).toBe(true));
    expect(calls.find((c) => c.method === "undoDesignPage")?.params).toEqual({
      ref: PAGE,
      expectedId: "r9"
    });
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).not.toBe(before)
    );
  });
});

describe("closeReviewLayer", () => {
  const layers = (card: boolean, panel: boolean) => {
    const close = vi.fn();
    const review = {
      select: { escape: vi.fn(() => card) },
      versions: { open: panel, close }
    } as unknown as CanvasReview;
    return { review, close };
  };

  it("closes the comment card or mode first, then the versions panel, and leaves Escape to the pane otherwise", () => {
    const both = layers(true, true);
    expect(closeReviewLayer(both.review)).toBe(true);
    expect(both.close).not.toHaveBeenCalled();
    const panel = layers(false, true);
    expect(closeReviewLayer(panel.review)).toBe(true);
    expect(panel.close).toHaveBeenCalled();
    expect(closeReviewLayer(layers(false, false).review)).toBe(false);
    expect(closeReviewLayer(undefined)).toBe(false);
  });
});
