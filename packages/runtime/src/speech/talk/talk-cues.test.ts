import { describe, expect, it } from "vitest";
import { TALK_PHRASES } from "../../agent/presentation/display-catalog/talk-phrases.js";
import { DISPLAY_LOCALES } from "../../agent/presentation/display-locale.js";
import { fillerCue, statusCue } from "./talk-cues.js";

describe("talk cues", () => {
  it("speaks a sentence for every family in every catalog language", () => {
    for (const locale of DISPLAY_LOCALES) {
      const { status, filler } = TALK_PHRASES[locale];
      expect(filler.trim()).not.toBe("");
      for (const sentence of Object.values(status)) expect(sentence.trim()).not.toBe("");
    }
  });

  it("follows the talk locale, with the base language for an unknown one", () => {
    expect(statusCue("de-DE", "read")).toBe("Ich lese die Datei.");
    expect(statusCue("zh-CN", "web")).toBe("我正在上网查一下。");
    expect(fillerCue("fr")).toBe("Un instant.");
    expect(fillerCue("sv")).toBe("One moment.");
  });
});
