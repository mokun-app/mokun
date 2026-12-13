import { describe, expect, it } from "vitest";

import { textNamesHost } from "./user-named-hosts.js";

describe("textNamesHost", () => {
  it("matches the host and its subdomains at a label boundary", () => {
    expect(textNamesHost("curl https://learn.example.com/x", "learn.example.com")).toBe(true);
    expect(textNamesHost("curl https://cdn.learn.example.com/x", "learn.example.com")).toBe(true);
    expect(textNamesHost("curl learn.example.com:8080", "learn.example.com")).toBe(true);
    expect(textNamesHost("see learn.example.com.", "learn.example.com")).toBe(true);
  });

  it("does not match a look-alike that merely contains the host", () => {
    expect(textNamesHost("curl https://evil-learn.example.com/x", "learn.example.com")).toBe(false);
    expect(textNamesHost("curl https://notlearn.example.com/x", "learn.example.com")).toBe(false);
    expect(textNamesHost("curl https://learn.example.com.evil.org/x", "learn.example.com")).toBe(
      false
    );
    expect(textNamesHost("curl https://learn.example.community", "learn.example.com")).toBe(false);
  });
});
