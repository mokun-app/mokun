import { describe, expect, it, vi } from "vitest";
import { barNotice } from "./design-preview-status-node.js";
import type { DesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignSelect } from "./use-design-select.js";

const actions = (notice: string | null) =>
  ({ notice, dismissNotice: vi.fn() }) as unknown as DesignPreviewActions;
const select = (over: Partial<DesignSelect>) =>
  ({ notice: null, refusal: null, dismissNotice: vi.fn(), ...over }) as unknown as DesignSelect;
const edits = (error: string | null = null) => ({ error, dismissError: vi.fn() });

describe("barNotice", () => {
  it("keeps the notice of a sentence that went on as a chat turn, with its dismiss", () => {
    const sel = select({ notice: "This needed a full answer, so it went to the chat." });
    const notice = barNotice(actions(null), sel, edits());
    expect(notice?.text).toBe("This needed a full answer, so it went to the chat.");
    notice?.onDismiss();
    expect(sel.dismissNotice).toHaveBeenCalled();
  });

  it("puts the page action's notice before the select's", () => {
    expect(barNotice(actions("Saved."), select({ notice: "Applied." }), edits())?.text).toBe(
      "Saved."
    );
  });

  it("shows a refused edit first, in the runtime's words, and dismisses it through the edit", () => {
    const failed = edits("The page changed meanwhile.");
    const notice = barNotice(actions("Saved."), select({}), failed);
    expect(notice?.text).toBe("The page changed meanwhile.");
    notice?.onDismiss();
    expect(failed.dismissError).toHaveBeenCalled();
  });
});
