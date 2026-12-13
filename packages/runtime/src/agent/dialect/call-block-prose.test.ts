import { describe, expect, it } from "vitest";
import { CallBlockProseFilter } from "./call-block-prose.js";

function feedAll(chunks: string[]): string {
  const filter = new CallBlockProseFilter();
  return chunks.map((chunk) => filter.push(chunk)).join("");
}

describe("CallBlockProseFilter", () => {
  it("passes plain prose through unchanged", () => {
    expect(feedAll(["Hello ", "world."])).toBe("Hello world.");
  });

  it("drops every call block, with delimiters split across chunks", () => {
    expect(
      feedAll([
        "before <tool_c",
        'all>{"name":"a","arguments":{}}</tool_',
        "call> between <inv",
        'oke name="b"><parameter name="x">1</parameter></inv',
        "oke> after"
      ])
    ).toBe("before  between  after");
  });

  it("releases a held partial opener that turns out to be prose", () => {
    expect(feedAll(["a <tool", "s are fine"])).toBe("a <tools are fine");
  });

  it("contributes nothing for an unterminated block", () => {
    const filter = new CallBlockProseFilter();
    expect(filter.push('lead <functioncall>{"name":')).toBe("lead ");
    expect(filter.push('"x","arguments":{"rows":[1,2,3')).toBe("");
    expect(filter.consumedChars).toBe(
      'lead <functioncall>{"name":'.length + '"x","arguments":{"rows":[1,2,3'.length
    );
  });
});
