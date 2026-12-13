import { describe, expect, it } from "vitest";
import {
  allowLink,
  consentKey,
  definitionDigest,
  hasLinkConsent,
  isLinkAllowed,
  linkScope,
  revokeLinks,
  AGENT_LINK_CONSENT_KEY
} from "./agent-link-consent.js";
import type { StorageLike } from "./storage.js";

function memory(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key)
  };
}

const morning = { name: "Morning", source: "project", trustDigest: "d1" };

describe("agent link consent", () => {
  it("asks until the agent is allowed once, then not again", () => {
    const storage = memory();
    const key = consentKey(morning, linkScope(morning, "p1", "/work/a"));
    expect(isLinkAllowed(storage, key)).toBe(false);
    allowLink(storage, key);
    allowLink(storage, key);
    expect(isLinkAllowed(storage, key)).toBe(true);
    expect(JSON.parse(storage.data.get(AGENT_LINK_CONSENT_KEY) ?? "[]")).toHaveLength(1);
  });

  it("keeps the same handle in another project or Code workspace apart", () => {
    const a = linkScope(morning, "p1", "/work/a");
    expect(consentKey(morning, a)).not.toBe(consentKey(morning, linkScope(morning, "p2", "")));
    const codeA = linkScope(morning, null, "/work/a");
    const codeB = linkScope(morning, null, "/work/b");
    expect(consentKey(morning, codeA)).not.toBe(consentKey(morning, codeB));
  });

  it("keeps an import shadowing a project file apart from it", () => {
    const scope = linkScope(morning, "p1", "");
    const storage = memory();
    allowLink(storage, consentKey(morning, scope));
    const imported = { ...morning, source: "claude" };
    expect(consentKey(imported, scope)).not.toBe(consentKey(morning, scope));
    expect(isLinkAllowed(storage, consentKey(imported, scope))).toBe(false);
    // Revoke still forgets the handle whatever its source.
    allowLink(storage, consentKey(imported, scope));
    revokeLinks(storage, scope, "morning");
    expect(hasLinkConsent(storage, scope, "morning")).toBe(false);
  });

  it("shares an app-wide agent across projects", () => {
    const user = { name: "a", source: "user", trustDigest: "d" };
    expect(consentKey(user, linkScope(user, "p1", ""))).toBe(
      consentKey({ ...user, name: "A" }, linkScope(user, "p2", ""))
    );
  });

  it("asks again when the file's powers changed", () => {
    const scope = linkScope(morning, "p1", "");
    const storage = memory();
    allowLink(storage, consentKey(morning, scope));
    expect(isLinkAllowed(storage, consentKey({ ...morning, trustDigest: "d2" }, scope))).toBe(
      false
    );
  });

  it("digests the powers itself when the runtime sent no digest", () => {
    const plain = { name: "a", source: "project", grants: ["WebSearch"] };
    expect(definitionDigest(plain)).toBe(definitionDigest({ ...plain }));
    expect(definitionDigest(plain)).not.toBe(definitionDigest({ ...plain, grants: [] }));
    expect(definitionDigest(plain)).not.toBe(definitionDigest({ ...plain, script: "echo" }));
  });

  it("revokes every remembered definition of one agent only", () => {
    const scope = linkScope(morning, "p1", "");
    const storage = memory();
    allowLink(storage, consentKey(morning, scope));
    allowLink(storage, consentKey({ ...morning, trustDigest: "d2" }, scope));
    allowLink(storage, consentKey({ ...morning, name: "other" }, scope));
    expect(hasLinkConsent(storage, scope, "MORNING")).toBe(true);
    revokeLinks(storage, scope, "morning");
    expect(hasLinkConsent(storage, scope, "morning")).toBe(false);
    expect(hasLinkConsent(storage, scope, "other")).toBe(true);
  });

  it("reads a damaged store as nothing allowed and works without storage", () => {
    expect(isLinkAllowed(memory({ [AGENT_LINK_CONSENT_KEY]: "{oops" }), "k")).toBe(false);
    expect(isLinkAllowed(memory({ [AGENT_LINK_CONSENT_KEY]: '{"a":1}' }), "k")).toBe(false);
    expect(isLinkAllowed(null, "k")).toBe(false);
    expect(() => allowLink(null, "k")).not.toThrow();
    expect(() => revokeLinks(null, "s", "k")).not.toThrow();
    expect(hasLinkConsent(null, "s", "k")).toBe(false);
  });
});
