import { describe, expect, it } from "vitest";

import { shellWords } from "./shell-words.js";

const texts = (segment: string) => shellWords(segment).map((word) => word.text);

describe("shellWords", () => {
  it("dequotes the way the shell does", () => {
    expect(texts(`"r"m -rf '~/a b'`)).toEqual(["rm", "-rf", "~/a b"]);
    expect(texts("r\\m x\\ y")).toEqual(["rm", "x y"]);
    expect(texts("r\\\nm -rf")).toEqual(["rm", "-rf"]);
    expect(texts(`echo "a\\"b" "c\\d"`)).toEqual(["echo", 'a"b', "c\\d"]);
    expect(texts("echo 'a\\'")).toEqual(["echo", "a\\"]);
  });

  it("decodes ANSI-C $'…' strings", () => {
    expect(texts("$'\\x72m' $'a\\'b' $'\\162\\155' $'\\u0072m' $'a\\tb'")).toEqual([
      "rm",
      "a'b",
      "rm",
      "rm",
      "a\tb"
    ]);
  });

  it("flags words the shell still rewrites before running them", () => {
    const flags = (segment: string) => shellWords(segment).map((word) => word.expands);
    expect(flags('$x "$y" `id` /bin/r? r[m] {r,}m a{1..3}')).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true
    ]);
    expect(flags("'$x' '*' rm \\*")).toEqual([false, false, false, false]);
    expect(texts("[ -f a ] && { rm b; }")).toEqual([
      "[",
      "-f",
      "a",
      "]",
      "&&",
      "{",
      "rm",
      "b",
      ";",
      "}"
    ]);
    expect(shellWords("[ -f a ] && { rm b; }").some((word) => word.expands)).toBe(false);
  });
});
