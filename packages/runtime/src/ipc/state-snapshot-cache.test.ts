import { describe, expect, it } from "vitest";

import { OmitFieldsWireCache, SnapshotIdentityCache } from "./state-snapshot-cache.js";

describe("SnapshotIdentityCache", () => {
  it("keeps a repeated reference stable without re-serializing", () => {
    const cache = new SnapshotIdentityCache();
    const value = { a: 1 };
    expect(cache.stable("f", value)).toBe(value);
    expect(cache.stable("f", value)).toBe(value);
  });

  it("reuses the cached value for a JSON-equal rebuild", () => {
    const cache = new SnapshotIdentityCache();
    const first = cache.stable("f", { a: 1 });
    const equal = cache.stable("f", { a: 1 });
    expect(equal).toBe(first);
  });

  it("adopts the new value when the wire shape changes", () => {
    const cache = new SnapshotIdentityCache();
    const first = cache.stable("f", { a: 1 });
    const changed = cache.stable("f", { a: 2 });
    expect(changed).toEqual({ a: 2 });
    expect(changed).not.toBe(first);
  });

  it("treats absent and null the same across calls", () => {
    const cache = new SnapshotIdentityCache();
    expect(cache.stable("f", null)).toBeNull();
    expect(cache.stable("f", null)).toBeNull();
  });
});

describe("OmitFieldsWireCache", () => {
  type Item = { id: string; untrustedInput?: { text: string } };

  it("returns a list without the field as itself", () => {
    const cache = new OmitFieldsWireCache<Item, "untrustedInput">(["untrustedInput"]);
    const items = [{ id: "a" }, { id: "b" }];
    expect(cache.project(items)).toBe(items);
  });

  it("strips the field and keeps identities while the source stays", () => {
    const cache = new OmitFieldsWireCache<Item, "untrustedInput">(["untrustedInput"]);
    const tainted = { id: "b", untrustedInput: { text: "outside words" } };
    const items = [{ id: "a" }, tainted];
    const first = cache.project(items);
    expect(JSON.stringify(first)).not.toContain("outside words");
    expect(first[0]).toBe(items[0]);
    expect(cache.project(items)).toBe(first);
    const second = cache.project([...items]);
    expect(second[1]).toBe(first[1]);
    expect(tainted.untrustedInput.text).toBe("outside words");
  });
});
