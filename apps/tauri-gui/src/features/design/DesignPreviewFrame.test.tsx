// @vitest-environment jsdom
import { act, fireEvent, render, waitFor } from "@testing-library/react";
import type { DesignPreviewHostMessage } from "@mokun/runtime/design-preview-agent";
import { describe, expect, it, vi } from "vitest";
import {
  DESIGN_FRAME_SANDBOX,
  DesignPreviewFrame,
  type DesignFramePoster
} from "./DesignPreviewFrame.js";

const SRC = `mokun-design://localhost/${"c".repeat(32)}/artifacts/a/index.html?r=0`;

function mount() {
  const onAgentMessage = vi.fn();
  let poster: DesignFramePoster | null = null;
  const view = render(
    <DesignPreviewFrame
      mode="light"
      src={SRC}
      title="Landing"
      device="phone"
      zoom={0.5}
      picking
      onAgentMessage={onAgentMessage}
      onPoster={(post) => {
        poster = post;
      }}
    />
  );
  const frame = view.container.querySelector("iframe")!;
  return {
    view,
    frame,
    onAgentMessage,
    post: (message: DesignPreviewHostMessage) => poster?.(message)
  };
}

describe("DesignPreviewFrame", () => {
  it("runs the page in an opaque-origin sandbox: scripts, dialogs, forms; no same origin, no referrer", () => {
    const { frame } = mount();
    expect(DESIGN_FRAME_SANDBOX).toBe("allow-scripts allow-modals allow-forms");
    const tokens = frame.getAttribute("sandbox")!.split(/\s+/);
    expect(tokens).toEqual(["allow-scripts", "allow-modals", "allow-forms"]);
    for (const escape of ["allow-same-origin", "allow-popups", "allow-top-navigation"]) {
      expect(tokens).not.toContain(escape);
    }
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("src")).toBe(SRC);
  });

  it("lays a device out at its size and draws it at the zoom", () => {
    const { frame } = mount();
    expect(frame.style.width).toBe("390px");
    expect(frame.style.height).toBe("844px");
    expect(frame.style.transform).toBe("scale(0.5)");
  });

  it("listens only to its own frame and decodes the agent's messages", () => {
    const { frame, onAgentMessage } = mount();
    const message = { mokunDesignPreview: { type: "scroll", x: 1, y: 2 } };
    // Another window (a page script elsewhere, the app itself) does not speak for the page.
    window.dispatchEvent(new MessageEvent("message", { data: message, source: window }));
    expect(onAgentMessage).not.toHaveBeenCalled();
    const source = frame.contentWindow!;
    window.dispatchEvent(
      new MessageEvent("message", { data: { mokunDesignPreview: { type: "bogus" } }, source })
    );
    expect(onAgentMessage).not.toHaveBeenCalled();
    window.dispatchEvent(new MessageEvent("message", { data: message, source }));
    expect(onAgentMessage).toHaveBeenCalledWith({ type: "scroll", x: 1, y: 2 });
  });

  it("posts host messages into the frame under the host key", () => {
    const { frame, post } = mount();
    const spy = vi.spyOn(frame.contentWindow!, "postMessage");
    post({ type: "setMode", mode: "edit" });
    expect(spy).toHaveBeenCalledWith(
      { mokunDesignPreviewHost: { type: "setMode", mode: "edit" } },
      "*"
    );
  });

  it("says how to pick while a select mode is on", () => {
    const { view } = mount();
    expect(view.getByRole("status").textContent).toBe("Click an element · Esc cancels");
  });

  it("says it shows a draft while the page is being written, and not otherwise", () => {
    const view = render(
      <DesignPreviewFrame
        mode="light"
        src={SRC}
        title="Landing"
        device="fit"
        zoom="fit"
        picking={false}
        drafting
        onAgentMessage={vi.fn()}
        onPoster={vi.fn()}
      />
    );
    expect(view.getByRole("status").textContent).toBe("Drafting…");
    view.rerender(
      <DesignPreviewFrame
        mode="light"
        src={SRC}
        title="Landing"
        device="fit"
        zoom="fit"
        picking={false}
        onAgentMessage={vi.fn()}
        onPoster={vi.fn()}
      />
    );
    expect(view.queryByRole("status")).toBeNull();
  });

  describe("between two loads", () => {
    const NEXT = `mokun-design://localhost/${"c".repeat(32)}/artifacts/a/index.html?r=1`;

    function frames(container: HTMLElement): HTMLIFrameElement[] {
      return [...container.querySelectorAll("iframe")];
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

    const readyMessage = {
      type: "ready",
      url: SRC,
      title: "Landing",
      scroll: { x: 0, y: 0 },
      viewport: { width: 800, height: 600 }
    };

    /** The agent's `ready`, then its answer to the paint probe: the page shows something. */
    function up(frame: HTMLIFrameElement): void {
      agentSays(frame, readyMessage);
      agentSays(frame, { type: "paint", state: "complete", visible: 2, text: 40 });
    }

    function props(src: string | null, onAgentMessage = vi.fn()) {
      return {
        mode: "dark" as const,
        src,
        title: "Landing",
        device: "fit" as const,
        zoom: "fit" as const,
        picking: false,
        onAgentMessage,
        onPoster: vi.fn()
      };
    }

    it("keeps the first document out of sight until it is up, so no white frame shows in a dark pane", async () => {
      const view = render(<DesignPreviewFrame {...props(SRC)} />);
      const [first] = frames(view.container);
      expect(first!.style.opacity).toBe("0");
      up(first!);
      await waitFor(() => expect(first!.style.opacity).toBe(""));
      expect(frames(view.container)).toEqual([first]);
    });

    it("still reveals the first document when the pane re-renders between its ready and its paint", async () => {
      const view = render(<DesignPreviewFrame {...props(SRC)} />);
      const [first] = frames(view.container);
      fireEvent.load(first!);
      agentSays(first!, readyMessage);
      // A render re-runs the iframe's ref callback (null, then the element).
      view.rerender(<DesignPreviewFrame {...props(SRC)} title="Landing page" />);
      agentSays(first!, { type: "paint", state: "complete", visible: 2, text: 40 });
      await waitFor(() => expect(first!.style.opacity).toBe(""));
    });

    it("loads the next document under the one on screen and swaps once it is up", async () => {
      const onAgentMessage = vi.fn();
      const poster = vi.fn();
      const view = render(<DesignPreviewFrame {...props(SRC, onAgentMessage)} onPoster={poster} />);
      const [first] = frames(view.container);
      up(first!);
      await waitFor(() => expect(first!.style.opacity).toBe(""));

      view.rerender(<DesignPreviewFrame {...props(NEXT, onAgentMessage)} onPoster={poster} />);
      const [next, shown] = frames(view.container);
      expect(shown, "the page on screen stays mounted").toBe(first);
      expect(next!.getAttribute("src")).toBe(NEXT);
      expect(next!.style.opacity).toBe("0");
      expect(shown!.style.opacity).toBe("");
      expect(next!.getAttribute("aria-hidden")).toBe("true");

      // Only the newest document speaks for the page and takes the host's messages.
      onAgentMessage.mockClear();
      agentSays(shown!, { type: "scroll", x: 1, y: 1 });
      expect(onAgentMessage).not.toHaveBeenCalled();
      const spyShown = vi.spyOn(shown!.contentWindow!, "postMessage");
      const spyNext = vi.spyOn(next!.contentWindow!, "postMessage");
      const post = poster.mock.calls.at(-1)?.[0] as DesignFramePoster;
      post({ type: "setMode", mode: "edit" });
      expect(spyNext).toHaveBeenCalledOnce();
      expect(spyShown).not.toHaveBeenCalled();

      fireEvent.load(next!);
      up(next!);
      await waitFor(() => expect(frames(view.container)).toEqual([next]));
      expect(next!.style.opacity).toBe("");
      expect(next!.getAttribute("aria-hidden")).toBeNull();
    });

    it("says the page named by src is on screen only once that document has painted, not while the one before still shows", async () => {
      const onCurrent = vi.fn();
      const view = render(<DesignPreviewFrame {...props(SRC)} onCurrent={onCurrent} />);
      const [first] = frames(view.container);
      expect(onCurrent).toHaveBeenLastCalledWith(false);
      up(first!);
      await waitFor(() => expect(onCurrent).toHaveBeenLastCalledWith(true));

      view.rerender(<DesignPreviewFrame {...props(NEXT)} onCurrent={onCurrent} />);
      await waitFor(() => expect(onCurrent).toHaveBeenLastCalledWith(false));
      const [next] = frames(view.container);
      fireEvent.load(next!);
      up(next!);
      await waitFor(() => expect(onCurrent).toHaveBeenLastCalledWith(true));
    });

    it("drops what is waiting when a newer document replaces it, and everything when nothing is shown", async () => {
      const view = render(<DesignPreviewFrame {...props(SRC)} />);
      up(frames(view.container)[0]!);
      await waitFor(() => expect(frames(view.container)[0]!.style.opacity).toBe(""));
      view.rerender(<DesignPreviewFrame {...props(NEXT)} />);
      const newest = `${NEXT}&again`;
      view.rerender(<DesignPreviewFrame {...props(newest)} />);
      expect(frames(view.container).map((frame) => frame.getAttribute("src"))).toEqual([
        newest,
        SRC
      ]);
      view.rerender(<DesignPreviewFrame {...props(null)} />);
      expect(frames(view.container)).toEqual([]);
    });
  });

  describe("keyboard focus", () => {
    function mountWithFocus(wish: boolean) {
      const onTaken = vi.fn();
      const focus = vi.spyOn(HTMLIFrameElement.prototype, "focus");
      const view = render(
        <DesignPreviewFrame
          mode="light"
          src={SRC}
          title="Landing"
          device="fit"
          zoom="fit"
          picking={false}
          onAgentMessage={vi.fn()}
          onPoster={vi.fn()}
          focus={{ wish, onTaken }}
        />
      );
      return { view, frame: view.container.querySelector("iframe")!, onTaken, focus };
    }

    it("hands the page the keyboard once it is up, and only once", async () => {
      const { frame, onTaken, focus } = mountWithFocus(true);
      // The document still loads: the wish waits.
      expect(focus).not.toHaveBeenCalled();
      fireEvent.load(frame);
      act(() => {
        for (const message of [
          {
            type: "ready",
            url: SRC,
            title: "",
            scroll: { x: 0, y: 0 },
            viewport: { width: 8, height: 6 }
          },
          { type: "paint", state: "complete", visible: 1, text: 1 }
        ]) {
          window.dispatchEvent(
            new MessageEvent("message", {
              data: { mokunDesignPreview: message },
              source: frame.contentWindow
            })
          );
        }
      });
      await waitFor(() => expect(onTaken).toHaveBeenCalledTimes(1));
      expect(focus).toHaveBeenCalledTimes(1);
      focus.mockRestore();
    });

    it("leaves the keyboard alone without a wish", async () => {
      const { frame, onTaken, focus } = mountWithFocus(false);
      fireEvent.load(frame);
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      });
      expect(focus).not.toHaveBeenCalled();
      expect(onTaken).not.toHaveBeenCalled();
      focus.mockRestore();
    });
  });
});
