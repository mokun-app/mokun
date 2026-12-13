import { describe, expect, it } from "vitest";
import { handleChatCardTool } from "./chat-card-tool-handlers.js";

describe("handleChatCardTool", () => {
  it("confirms follow-up chips", () => {
    const result = JSON.parse(
      handleChatCardTool("suggest_followups", { suggestions: ["Mehr dazu?"] }) ?? ""
    );
    expect(result).toEqual({ success: true, note: "Shown to the user as follow-up chips." });
  });

  it("errors without a usable suggestion", () => {
    const result = JSON.parse(
      handleChatCardTool("suggest_followups", { suggestions: [" "] }) ?? ""
    );
    expect(result.success).toBe(false);
  });

  it("confirms places with their names and tells the model not to list the addresses", () => {
    const result = JSON.parse(
      handleChatCardTool("show_places", {
        places: [{ name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin" }, "Bar Muster"]
      }) ?? ""
    );
    expect(result.success).toBe(true);
    expect(result.places).toEqual(["Café Beispiel", "Bar Muster"]);
    expect(result.note).toContain("do not repeat the addresses as a list unless asked");
  });

  it("errors when no place has a name", () => {
    const result = JSON.parse(
      handleChatCardTool("show_places", { places: [{ address: "x" }] }) ?? ""
    );
    expect(result.success).toBe(false);
  });

  it("ignores other tools", () => {
    expect(handleChatCardTool("draft_email", {})).toBeNull();
  });
});
