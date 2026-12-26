import { describe, expect, it } from "vitest";

import { remoteObjectText } from "./browser-pane-log-entries.js";

describe("remoteObjectText", () => {
  it("renders primitives, objects and CDP fallbacks", () => {
    expect(remoteObjectText({ type: "string", value: "hello" })).toBe("hello");
    expect(remoteObjectText({ type: "number", value: 42 })).toBe("42");
    expect(remoteObjectText({ type: "object", value: { a: 1 } })).toBe('{"a":1}');
    expect(remoteObjectText({ type: "object", subtype: "null", value: null })).toBe("null");
    expect(remoteObjectText({ type: "number", unserializableValue: "-0" })).toBe("-0");
    expect(remoteObjectText({ type: "function", description: "function f() {}" })).toBe(
      "function f() {}"
    );
    expect(remoteObjectText({ type: "object" })).toBe("<object>");
  });
});
