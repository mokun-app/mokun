import { describe, expect, it } from "vitest";
import { lineHoldsCredential } from "./credential-shape.js";

const mixed = "aB3dE5gH7jK9mN2pQ4sT6vX8";

describe("lineHoldsCredential", () => {
  it("flags known credential shapes whatever the key is called", () => {
    const jwtPart = "abcdEFGH1234";
    for (const value of [
      `sk-${mixed}`,
      `ghp_${"a1B2c3D4e5".repeat(4)}`,
      `AKIA${"ABCD1234".repeat(2)}`,
      `xoxb-${"1234567890"}-abcdefgh`,
      `eyJ${jwtPart}.${jwtPart}.${jwtPart}`
    ]) {
      expect(lineHoldsCredential(`const x = "${value}";`)).toBe(true);
    }
    expect(lineHoldsCredential('const pem = "-----BEGIN RSA PRIVATE KEY-----";')).toBe(true);
  });

  it("flags opaque high-entropy material under a secret-named key", () => {
    expect(lineHoldsCredential(`const cfg = { apiKey: "${mixed}" };`)).toBe(true);
  });

  it("ignores labels, token names and placeholders under a secret-named key", () => {
    for (const line of [
      'const t = { password: "Passwort" };',
      'const s = { token: "colors.primary" };',
      'login({ password: "password" });',
      'const authToken = "auth_token_key";',
      'const secret = "your secret goes here";',
      'const apiKey = "REPLACE_ME_WITH_KEY";'
    ]) {
      expect(lineHoldsCredential(line)).toBe(false);
    }
  });

  it("reads an unterminated run of backslashes in linear time", () => {
    const line = `const path = "${"\\".repeat(4000)}`;
    const startedAt = performance.now();
    expect(lineHoldsCredential(line)).toBe(false);
    expect(performance.now() - startedAt).toBeLessThan(200);
  });

  it("still reads an escaped quote inside a literal", () => {
    expect(lineHoldsCredential('const k = "a\\"b"; const t = "ghp_' + "a".repeat(36) + '";')).toBe(
      true
    );
  });
});
