// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDesignElementReach } from "./use-design-element-reach.js";

const page = { sessionId: "s1", ref: "artifacts/a.html" };
const target = {
  anchor: {
    selector: "#list > li",
    label: "li",
    rect: { x: 0, y: 0, width: 1, height: 1 },
    viewport: { width: 2, height: 2 }
  },
  style: { display: "list-item" }
};

function reach(result: unknown) {
  const executeRaw = vi.fn(async () => ({ kind: "ok" as const, result }));
  const chatStore = { executeRaw } as never;
  const hook = renderHook(() => useDesignElementReach(chatStore, page, { target }));
  return { executeRaw, hook };
}

describe("useDesignElementReach", () => {
  it("asks with a preview, which writes nothing, and reports a script-built element", async () => {
    const { executeRaw, hook } = reach({ success: false, code: "edit_target_missing" });
    await waitFor(() => expect(hook.result.current).toBe(true));
    expect(executeRaw).toHaveBeenCalledWith(
      "editDesignPage",
      expect.objectContaining({ preview: true }),
      { sessionId: "s1" }
    );
  });

  it("leaves an element editable for any other answer", async () => {
    const { executeRaw, hook } = reach({ success: true, css: "" });
    await waitFor(() => expect(executeRaw).toHaveBeenCalled());
    expect(hook.result.current).toBe(false);
  });
});
