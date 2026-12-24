import { describe, expect, it } from "vitest";
import { acceptLanguageForQuery } from "./web-search-backends.js";

describe("acceptLanguageForQuery", () => {
  it("prefers the language the query is written in", () => {
    expect(acceptLanguageForQuery("最新の認証ドキュメントを調べて")).toBe("ja,*;q=0.5");
    expect(acceptLanguageForQuery("последние новости о серверах")).toBe("ru,*;q=0.5");
  });

  it("states no preference instead of a fixed en-US", () => {
    expect(acceptLanguageForQuery("ramen")).toBe("*");
  });
});
