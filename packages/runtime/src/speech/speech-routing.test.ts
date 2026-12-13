import { describe, expect, it } from "vitest";
import { isChineseScript, routeSpeech, supertonicLanguage } from "./speech-routing.js";

describe("routeSpeech", () => {
  it("sends Han text without kana to the Chinese engine", () => {
    expect(routeSpeech("今天天气很好，我们去公园散步吧。")).toEqual({
      engine: "kokoro-zh",
      lang: "zh"
    });
  });

  it("keeps Latin words inside Chinese text on the Chinese engine", () => {
    expect(routeSpeech("请打开 Wi-Fi 设置然后重新启动路由器").engine).toBe("kokoro-zh");
  });

  it("treats Japanese (kana present) as Supertonic even when kanji dominate", () => {
    expect(routeSpeech("東京へ行きます。").engine).toBe("supertonic");
    expect(routeSpeech("東京へ行きます。").lang).toBe("na");
  });

  it("follows a ja or ko language hint even for kanji-only text", () => {
    expect(routeSpeech("東京大学", "ja-JP")).toEqual({ engine: "supertonic", lang: "ja" });
    expect(routeSpeech("大韓民國", "ko")).toEqual({ engine: "supertonic", lang: "ko" });
  });

  it("maps the caller's language onto Supertonic's codes", () => {
    expect(routeSpeech("Guten Morgen", "de-AT")).toEqual({ engine: "supertonic", lang: "de" });
    expect(routeSpeech("Bom dia", "pt_BR")).toEqual({ engine: "supertonic", lang: "pt" });
  });

  it("falls back to language-agnostic input for unknown or missing languages", () => {
    expect(supertonicLanguage(undefined)).toBe("na");
    expect(supertonicLanguage("xx")).toBe("na");
    expect(supertonicLanguage("")).toBe("na");
    expect(supertonicLanguage("zh-CN")).toBe("na");
  });
});

describe("isChineseScript", () => {
  it("needs a Han majority among letters", () => {
    expect(isChineseScript("我 love 你好 世界 今天")).toBe(true);
    expect(isChineseScript("hello 你好 and many more latin words")).toBe(false);
    expect(isChineseScript("12345 !!!")).toBe(false);
    expect(isChineseScript("안녕하세요 你好")).toBe(false);
  });
});
