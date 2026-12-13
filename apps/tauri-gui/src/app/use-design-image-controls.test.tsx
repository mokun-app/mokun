// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignEditTargetView } from "../domain/design-edit.js";
import { useDesignImageControls } from "./use-design-image-controls.js";

const target: DesignEditTargetView = {
  anchor: {
    selector: "figure",
    label: "Image",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  },
  style: {},
  image: { selector: "figure img", src: "images/a.jpg", objectFit: "fill" }
};
const page = { sessionId: "s3", ref: "artifacts/a/a.html" };

function setup(answer: unknown = { success: true, id: "att-9", attachment: { id: "att-9" } }) {
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result: answer }));
  const direct = { onDirectEdit: vi.fn(), report: vi.fn() };
  const edits = { target, patchImage: vi.fn() };
  const hook = renderHook(() =>
    useDesignImageControls({ chatStore: { executeRaw } as never, page, direct, edits })
  );
  return { hook, executeRaw, direct, edits };
}

describe("useDesignImageControls", () => {
  it("stores the chosen picture, then writes it into the page for the image's own selector", async () => {
    const { hook, direct, executeRaw } = setup();
    act(() => hook.result.current.replace(new File(["x"], "new.webp", { type: "image/webp" })));
    expect(hook.result.current.busy).toBe(true);
    await waitFor(() => expect(direct.onDirectEdit).toHaveBeenCalled());
    expect(executeRaw).toHaveBeenCalledWith(
      "attach",
      expect.objectContaining({ filename: "new.webp" }),
      { sessionId: "s3" }
    );
    expect(direct.onDirectEdit).toHaveBeenCalledWith({
      edit: { kind: "image", selector: "figure img", attachmentId: "att-9" }
    });
    await waitFor(() => expect(hook.result.current.busy).toBe(false));
  });

  it("reports a file it cannot send, and the runtime's refusal to store it, in the bar's error place", async () => {
    const { hook, direct, executeRaw } = setup();
    act(() => hook.result.current.replace(new File(["x"], "logo.svg", { type: "image/svg+xml" })));
    expect(direct.report).toHaveBeenCalledWith("Choose a PNG, JPEG, WebP, GIF or AVIF picture.");
    expect(executeRaw).not.toHaveBeenCalled();

    const refused = setup({ success: false, reason: "This file is not a picture." });
    act(() => refused.hook.result.current.replace(new File(["x"], "a.png", { type: "image/png" })));
    await waitFor(() =>
      expect(refused.direct.report).toHaveBeenCalledWith("This file is not a picture.")
    );
    expect(refused.direct.onDirectEdit).not.toHaveBeenCalled();
  });

  it("writes the alt text as an attribute of the image and shows it at once; an empty text marks it decorative", () => {
    const { hook, direct, edits } = setup();
    act(() => hook.result.current.setAlt("A station"));
    expect(direct.onDirectEdit).toHaveBeenLastCalledWith({
      edit: { kind: "attribute", selector: "figure img", name: "alt", value: "A station" }
    });
    expect(edits.patchImage).toHaveBeenLastCalledWith({ alt: "A station" });
    act(() => hook.result.current.setAlt(""));
    expect(direct.onDirectEdit).toHaveBeenLastCalledWith({
      edit: { kind: "attribute", selector: "figure img", name: "alt", value: "" }
    });
  });
});
