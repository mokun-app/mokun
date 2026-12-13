// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, type JSX } from "react";
import type { NativeChatDrop } from "../../infrastructure/tauri/chat-drop-bridge.js";
import { folderRejection } from "./attachment-input.js";
import { useChatFileDrop, type ChatFileDropHandlers } from "./use-chat-file-drop.js";

const bridge = vi.hoisted(() => ({
  handler: null as ((event: NativeChatDrop) => void) | null,
  unlisten: vi.fn()
}));

vi.mock("../../infrastructure/tauri/chat-drop-bridge.js", () => ({
  subscribeNativeChatDrop: async (handler: (event: NativeChatDrop) => void) => {
    bridge.handler = handler;
    return bridge.unlisten;
  }
}));

function Target({ handlers }: { handlers: ChatFileDropHandlers }): JSX.Element {
  const ref = useRef<HTMLElement | null>(null);
  const drop = useChatFileDrop(ref, true, handlers);
  return (
    <section
      ref={(node) => {
        ref.current = node;
        if (node) {
          node.getBoundingClientRect = () =>
            ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 }) as DOMRect;
        }
      }}
      aria-label="Drop target"
      data-active={drop.dragActive ? "yes" : "no"}
      {...drop.dropProps}
    />
  );
}

function transfer(list: File[], items: unknown[] = []): unknown {
  return {
    types: ["Files"],
    files: Object.assign([...list], { item: (index: number) => list[index] ?? null }),
    items,
    dropEffect: "none"
  };
}

describe("useChatFileDrop", () => {
  beforeEach(() => {
    bridge.handler = null;
    bridge.unlisten.mockClear();
  });

  it("delivers browser drops as files and refuses folders", () => {
    const onFiles = vi.fn();
    const onReject = vi.fn();
    render(<Target handlers={{ onFiles, onReject }} />);
    const target = screen.getByLabelText("Drop target");
    const doc = new File(["a"], "a.txt");
    fireEvent.dragOver(target, { dataTransfer: transfer([doc]) });
    expect(target.getAttribute("data-active")).toBe("yes");
    fireEvent.drop(target, {
      dataTransfer: transfer(
        [doc, new File([""], "photos")],
        [
          { kind: "file", webkitGetAsEntry: () => ({ isDirectory: false, name: "a.txt" }) },
          { kind: "file", webkitGetAsEntry: () => ({ isDirectory: true, name: "photos" }) }
        ]
      )
    });
    expect(onFiles).toHaveBeenCalledWith([doc]);
    expect(onReject).toHaveBeenCalledWith("photos", folderRejection("photos"));
    expect(target.getAttribute("data-active")).toBe("no");
    expect(bridge.handler).toBeNull();
  });

  it("ignores non-file drags", () => {
    const onFiles = vi.fn();
    render(<Target handlers={{ onFiles, onReject: vi.fn() }} />);
    const target = screen.getByLabelText("Drop target");
    fireEvent.dragOver(target, { dataTransfer: { types: ["text/plain"], files: [], items: [] } });
    expect(target.getAttribute("data-active")).toBe("no");
  });

  it("routes native drops inside the target to grants and rejections", async () => {
    const onGrants = vi.fn();
    const onReject = vi.fn();
    const { unmount } = render(<Target handlers={{ onFiles: vi.fn(), onReject, onGrants }} />);
    await waitFor(() => expect(bridge.handler).not.toBeNull());
    const target = screen.getByLabelText("Drop target");
    act(() => bridge.handler?.({ phase: "hover", x: 50, y: 50 }));
    expect(target.getAttribute("data-active")).toBe("yes");
    act(() => bridge.handler?.({ phase: "leave" }));
    expect(target.getAttribute("data-active")).toBe("no");
    // Outside the chat column: nothing is attached.
    act(() =>
      bridge.handler?.({
        phase: "drop",
        x: 500,
        y: 500,
        grants: [{ grantId: "g0", name: "outside.txt" }],
        rejected: []
      })
    );
    expect(onGrants).not.toHaveBeenCalled();
    act(() =>
      bridge.handler?.({
        phase: "drop",
        x: 10,
        y: 10,
        grants: [{ grantId: "g1", name: "a.txt" }],
        rejected: [{ name: "photos", reason: "folder" }]
      })
    );
    expect(onGrants).toHaveBeenCalledWith([{ grantId: "g1", name: "a.txt" }]);
    expect(onReject).toHaveBeenCalledWith("photos", folderRejection("photos"));
    unmount();
    expect(bridge.unlisten).toHaveBeenCalled();
  });
});
