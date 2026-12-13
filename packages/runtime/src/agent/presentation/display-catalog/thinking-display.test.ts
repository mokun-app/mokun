import { describe, expect, it } from "vitest";

import { localizeActionResult } from "../../../ipc/localized-state.js";
import { resolveChatThinkingCapabilities } from "../../../models/chat-thinking-capabilities.js";

describe("thinking picker text", () => {
  const declared = resolveChatThinkingCapabilities("qwen3.6-35b-a3b", {
    source: "declared",
    allowedOptions: ["none", "high"],
    defaultOption: "high"
  } as never);

  it("keeps the base text and carries its keys", () => {
    expect(declared.levels).toEqual([
      { id: "none", label: "Off", labelKey: "off" },
      { id: "high", label: "On", labelKey: "on" }
    ]);
    expect(declared.helpText).toBe("This model only switches thinking on or off.");
    expect(declared.helpKey).toBe("on_off");
  });

  it("shows labels and help in the caller's UI language", () => {
    expect(localizeActionResult("getThinkingVariants", declared, "de")).toMatchObject({
      levels: [
        { id: "none", label: "Aus" },
        { id: "high", label: "An" }
      ],
      helpText: "Dieses Modell kann das Denken nur ein- oder ausschalten."
    });
    expect(localizeActionResult("getThinkingVariants", declared, "en")).toBe(declared);
  });

  it("leaves a server's own level names and unknown help as they are", () => {
    const custom = resolveChatThinkingCapabilities("qwen3.6-35b-a3b", {
      source: "declared",
      allowedOptions: ["turbo", "ultra"]
    } as never);
    const localized = localizeActionResult("getThinkingVariants", custom, "ja") as {
      levels: Array<{ label: string }>;
    };
    expect(localized.levels.map((level) => level.label)).toEqual(["turbo", "ultra"]);
    const edited = { ...declared, helpText: "Custom help" };
    expect(localizeActionResult("getThinkingVariants", edited, "fr")).toMatchObject({
      helpText: "Custom help"
    });
  });
});
