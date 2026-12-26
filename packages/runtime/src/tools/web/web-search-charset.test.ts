import { describe, expect, it } from "vitest";
import { decodeResponseText } from "./web-fetch-page.js";

const SHIFT_JIS_HTML = Buffer.from(
  "3c6d65746120636861727365743d2253686966745f4a4953223e93fa967b8cea",
  "hex"
);

describe("decodeResponseText", () => {
  it("honours the Content-Type charset", async () => {
    const body = Buffer.from("cff0e8e2e5f2", "hex"); // "Привет" in windows-1251
    const text = await decodeResponseText(new Response(body), "text/html; charset=windows-1251");
    expect(text).toBe("Привет");
  });

  it("falls back to the page's <meta charset>", async () => {
    const text = await decodeResponseText(new Response(SHIFT_JIS_HTML), "text/html");
    expect(text).toContain("日本語");
  });

  it("decodes UTF-8 by default and survives an unknown label", async () => {
    expect(await decodeResponseText(new Response("café"), "text/html")).toBe("café");
    expect(await decodeResponseText(new Response("café"), "text/html; charset=x-nonsense")).toBe(
      "café"
    );
  });
});
