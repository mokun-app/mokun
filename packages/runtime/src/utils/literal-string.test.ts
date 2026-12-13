import { describe, expect, it } from "vitest";
import { escapeRegExp, replaceLiteral } from "./literal-string.js";

describe("replaceLiteral", () => {
  it("preserves $ / $' / $& in the replacement (JS replace patterns)", () => {
    expect(replaceLiteral("icon();", "icon();", "g.fillText('$', 1, 1);")).toBe(
      "g.fillText('$', 1, 1);"
    );
    expect(replaceLiteral("ab", "a", "$'")).toBe("$'b");
    expect(replaceLiteral("ab", "a", "$&")).toBe("$&b");
    expect(replaceLiteral("ab", "a", "$$")).toBe("$$b");
  });

  it("replaces only the first match unless replaceAll", () => {
    expect(replaceLiteral("a x a", "a", "b")).toBe("b x a");
    expect(replaceLiteral("a x a", "a", "b", true)).toBe("b x b");
  });

  it("is a no-op for empty oldText or missing needle", () => {
    expect(replaceLiteral("abc", "", "x")).toBe("abc");
    expect(replaceLiteral("abc", "z", "x")).toBe("abc");
  });
});

describe("escapeRegExp", () => {
  it("neutralizes metacharacters so they match literally", () => {
    const name = "foo.bar(baz)*";
    const re = new RegExp(`^${escapeRegExp(name)}$`);
    expect(re.test(name)).toBe(true);
    expect(re.test("fooXbar")).toBe(false);
  });
});
