import { describe, expect, it } from "vitest";
import { uiText } from "../i18n/ui-text.js";
import { chatDisplayTitle } from "./session-title.js";

describe("chatDisplayTitle", () => {
  it("keeps a real title and reads missing, empty and blank ones as the one default", () => {
    const fallback = uiText("sessions.row.untitled");
    expect(chatDisplayTitle("Garden plan")).toBe("Garden plan");
    expect(chatDisplayTitle(" Garden plan ")).toBe("Garden plan");
    for (const missing of [null, undefined, "", "   "]) {
      expect(chatDisplayTitle(missing)).toBe(fallback);
    }
  });
});
