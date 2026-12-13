import { describe, expect, it } from "vitest";
import { attachmentReferenceDetail, readAttachmentReference } from "./attachment-reference.js";

describe("readAttachmentReference", () => {
  it("reads a browser-element reference and drops anything else", () => {
    const reference = readAttachmentReference({
      kind: "browser_element",
      url: "https://example.com/login",
      title: "Login",
      tag: "button",
      selector: "#login > button",
      name: "Sign in",
      role: 4
    });
    expect(reference).toEqual({
      kind: "browser_element",
      url: "https://example.com/login",
      title: "Login",
      tag: "button",
      selector: "#login > button",
      name: "Sign in"
    });
    expect(attachmentReferenceDetail(reference!)).toBe(
      "Login\nhttps://example.com/login\n#login > button"
    );
    expect(readAttachmentReference({ kind: "file", url: "u", tag: "a", selector: "a" })).toBeNull();
    expect(readAttachmentReference({ kind: "browser_element", url: "u", tag: "a" })).toBeNull();
    expect(readAttachmentReference(null)).toBeNull();
  });
});
