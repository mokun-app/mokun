import { describe, expect, it } from "vitest";

import {
  findSecretPaths,
  isCredentialEntryName,
  isCredentialFileName,
  isCredentialFilePath,
  isCredentialTemplateName,
  redactSecretText,
  REDACTED_SECRET,
  ReplayRedactor,
  textHasSecret
} from "./redaction.js";

describe("ReplayRedactor", () => {
  it("leaves empty secret fields empty so restore cannot treat a handle as a key", () => {
    const value = new ReplayRedactor().redact({
      apiKey: "",
      providerApiKey: "",
      password: ""
    });
    expect(value).toEqual({ apiKey: "", providerApiKey: "", password: "" });
  });

  it("redacts secret fields and repeated text with stable opaque handles", () => {
    const redactor = new ReplayRedactor();
    const value = redactor.redact({
      apiKey: "sk-example-secret-123456789",
      header: "Bearer abc.def.ghi123456",
      repeated: "Bearer abc.def.ghi123456"
    });
    expect(JSON.stringify(value)).not.toContain("example-secret");
    expect(JSON.stringify(value)).not.toContain("abc.def");
    expect(value.header).toBe(value.repeated);
    expect(value.apiKey).toMatch(/^<SECRET_\d+>$/);
  });

  it("redacts only strings under a secret-looking key and keeps structure and scalars", () => {
    const input = {
      cookiesEnabled: true,
      secretsFound: 0,
      passwordPolicy: { minLength: 12, requireDigit: false },
      cookies: [{ a: 1 }],
      authorization: { granted: true, retries: 2 },
      tokenLimit: null
    };
    const out = new ReplayRedactor().redact(input);
    expect(out).toEqual(input);
  });

  it("still redacts string secrets under secret keys, nested or in arrays", () => {
    const redactor = new ReplayRedactor();
    const out = redactor.redact({
      apiKey: "example-key-1234567890",
      authorization: "Basic dXNlcjpwYXNz",
      cookies: [{ name: "sid", value: "example-session-value", secure: true, maxAge: 3600 }],
      note: "kept"
    });
    const json = JSON.stringify(out);
    for (const secret of ["example-key", "dXNlcjpwYXNz", "example-session-value"]) {
      expect(json).not.toContain(secret);
    }
    expect(out.apiKey).toMatch(/^<SECRET_\d+>$/);
    expect(out.authorization).toMatch(/^<SECRET_\d+>$/);
    expect(out.cookies[0]).toMatchObject({ secure: true, maxAge: 3600 });
    expect(out.cookies[0]?.value).toMatch(/^<SECRET_\d+>$/);
    expect(out.note).toBe("kept");
  });

  it("leaves a message without secrets exactly as it was, so persist and restore agree", () => {
    const message = {
      role: "assistant",
      toolCalls: [
        { name: "browser_cookies", args: { cookies: [{ n: 1 }, { n: 2 }], includeHttpOnly: true } }
      ],
      meta: { passwordPolicy: { minLength: 12 }, secretsFound: 0 }
    };
    const out = new ReplayRedactor().redact(message);
    expect(out).toEqual(message);
    expect(JSON.stringify(out)).toBe(JSON.stringify(message));
  });

  it("redacts vendor token shapes that carry no dash", () => {
    const fakes = [
      `ghp_${"a1B2".repeat(9)}`,
      `gho_${"c3D4".repeat(9)}`,
      `ghs_${"e5F6".repeat(9)}`,
      `github_pat_${"A1b2C3d4".repeat(5)}`,
      `${"sk"}_live_${"x9Y8".repeat(6)}`,
      `${"sk"}_test_${"x9Y8".repeat(6)}`,
      `AIza${"Qw3rTy".repeat(6)}`,
      `npm_${"Zx9Cv8".repeat(6)}`,
      `eyJ${"abcd".repeat(3)}.eyJ${"efgh".repeat(3)}.${"ijkl".repeat(3)}`
    ];
    const redactor = new ReplayRedactor();
    for (const fake of fakes) {
      const out = redactor.redact(`token was ${fake} in output`);
      expect(out, fake).not.toContain(fake);
      expect(out).toMatch(/<SECRET_\d+>/);
      expect(textHasSecret(fake), fake).toBe(true);
    }
  });

  it("redacts key=value and JSON key/value pairs inside free text, value only", () => {
    const redactor = new ReplayRedactor();
    const env = redactor.redact("db_password=hunter2hunter2 and api_key: abcdef123456");
    expect(env).not.toContain("hunter2hunter2");
    expect(env).not.toContain("abcdef123456");
    expect(env).toContain("db_password=");
    const json = redactor.redact('{"password": "correct-horse-battery", "user": "ann"}');
    expect(json).not.toContain("correct-horse-battery");
    expect(json).toContain('"user": "ann"');
    const escaped = redactor.redact(
      JSON.stringify({ out: '{"client_secret":"s3cr3t-value-123"}' })
    );
    expect(escaped).not.toContain("s3cr3t-value-123");
  });

  it("keeps variable references and short or unrelated values readable", () => {
    const redactor = new ReplayRedactor();
    const text = "password=$DB_PASS token: ${TOKEN} maxTokens: 4096 secret=<placeholder>";
    expect(redactor.redact(text)).toBe(text);
  });

  it("reduces attachment paths to non-sensitive metadata", () => {
    const ref = new ReplayRedactor().attachmentRef({
      path: "/Users/private/Photos/example.png",
      mediaType: "image/png",
      size: 42
    });
    expect(ref).toEqual({ name: "example.png", mediaType: "image/png", size: 42 });
  });
});

describe("secret detection (the redactor's rules, without rewriting)", () => {
  it("reports where a structured value holds a secret", () => {
    expect(
      findSecretPaths({
        name: "github",
        env: { API_KEY: "abc", PATH: "/usr/bin" },
        args: ["--token-file", "Bearer abc.def.ghi123456"],
        password: ""
      })
    ).toEqual(["env.API_KEY", "args[1]"]);
  });

  it("reports secret strings, not flags, counters or structures under secret-looking keys", () => {
    expect(
      findSecretPaths({
        cookiesEnabled: true,
        secretsFound: 0,
        passwordPolicy: { minLength: 12 },
        cookies: [{ a: 1 }, { value: "example-session-value" }],
        authorization: { granted: true }
      })
    ).toEqual(["cookies[1].value"]);
    expect(findSecretPaths({ authorization: "Basic dXNlcjpwYXNz" })).toEqual(["authorization"]);
  });

  it("finds token shapes in free text and stays quiet on ordinary text", () => {
    expect(textHasSecret("export OPENAI_API_KEY=sk-live-abcdef")).toBe(true);
    expect(textHasSecret("https://example.com/hook?token=abc123")).toBe(true);
    expect(textHasSecret("Run the linter, then the tests.")).toBe(false);
  });

  it("treats credential-named env vars and headers as secrets, not token counters", () => {
    for (const name of [
      "GITHUB_TOKEN",
      "X-Api-Key",
      "Authorization",
      "DB_PASSWORD",
      "clientSecret"
    ]) {
      expect(isCredentialEntryName(name)).toBe(true);
    }
    for (const name of ["maxTokens", "PATH", "HOME", "LOG_LEVEL", "keyboardLayout"]) {
      expect(isCredentialEntryName(name)).toBe(false);
    }
  });
});

describe("index-stable redaction and credential files", () => {
  it("replaces every secret with one fixed placeholder, the same on every call", () => {
    const text = "Login mit password=Wintergarten2025 und Header Bearer abc.def.ghi";
    const once = redactSecretText(text);
    expect(once).toBe(redactSecretText(text));
    expect(once).toContain(`password=${REDACTED_SECRET}`);
    expect(once).not.toContain("Wintergarten2025");
    expect(once).not.toContain("abc.def.ghi");
    expect(redactSecretText("Die Wartung ist für März geplant.")).toBe(
      "Die Wartung ist für März geplant."
    );
  });

  it("knows dotenv files, keys and key stores, and leaves ordinary files alone", () => {
    for (const file of [
      "/w/app/.env",
      "/w/app/.env.local",
      "/w/certs/server.PEM",
      "/w/home/.ssh/config",
      "/w/home/id_ed25519",
      "/w/home/.netrc",
      "/w/store/client.p12"
    ]) {
      expect(isCredentialFilePath(file)).toBe(true);
    }
    for (const file of ["/w/docs/Vertrag.pdf", "/w/talks/Pitch.key", "/w/app/environment.md"]) {
      expect(isCredentialFilePath(file)).toBe(false);
    }
  });
});

describe("assignments of environment variables", () => {
  const redacted = (text: string) => new ReplayRedactor().redact(text);

  it("keep their name, so a stored command can still be read", () => {
    expect(redacted("docker run -e API_TOKEN=dev-demo-123 shelf")).toBe(
      "docker run -e API_TOKEN=<SECRET_1> shelf"
    );
    expect(redacted('export DB_PASSWORD="hunter two"')).not.toContain("hunter");
    expect(redacted("SIGNING_KEY = a\"b'c,d\nPORT=80")).toBe("SIGNING_KEY = <SECRET_1>\nPORT=80");
  });

  it("are replaced whole when only part of the value has a known shape", () => {
    expect(redacted("API_KEY=sk-abcdefghijklmnop.tail9")).not.toContain("tail9");
  });

  it("stay as they are when they name a variable or were replaced before", () => {
    for (const text of ["API_TOKEN=$API_TOKEN", 'API_TOKEN="${CI_TOKEN}" x', "A_KEY=<SECRET_4>"]) {
      expect(redacted(text)).toBe(text);
      expect(textHasSecret(text)).toBe(false);
    }
    expect(textHasSecret("API_TOKEN=$ecret-demo")).toBe(true);
  });
});

describe("credential file names", () => {
  it("names the files the shell sandbox closes, and lets templates through", () => {
    for (const name of [".env", ".ENV.local", "credentials", "credentials.json", "app.keystore"]) {
      expect(isCredentialFileName(name), name).toBe(true);
    }
    for (const name of ["notes.txt", "envfile.md", "credentials.md"]) {
      expect(isCredentialFileName(name), name).toBe(false);
    }
    for (const name of [".env.example", ".env.local.sample", "server.pem.template", ".env.dist"]) {
      expect(isCredentialTemplateName(name), name).toBe(true);
    }
    expect(isCredentialTemplateName(".env")).toBe(false);
    expect(isCredentialTemplateName("readme.example")).toBe(false);
  });
});

describe("private key blocks on adversarial text", () => {
  const BEGIN = "-----BEGIN PRIVATE KEY-----";
  const END = "-----END PRIVATE KEY-----";

  it("redacts a closed block and keeps surrounding text and unclosed headers", () => {
    const text = `a ${BEGIN} x\ny ${END} b ${BEGIN} tail`;
    expect(redactSecretText(text)).toBe(`a ${REDACTED_SECRET} b ${BEGIN} tail`);
    expect(textHasSecret(text)).toBe(true);
    expect(textHasSecret(`${BEGIN} tail`)).toBe(false);
  });

  it("handles ~100 KB of unclosed headers, also with a fake END and a real block after", () => {
    const flood = `${BEGIN}\n`.repeat(3500);
    expect(textHasSecret(flood)).toBe(false);
    expect(redactSecretText(flood)).toBe(flood);
    const fake = `${flood}-----END CERTIFICATE-----\n`.repeat(2);
    expect(redactSecretText(fake)).toBe(fake);
    const withKey = `${flood}${BEGIN}\nabc\n${END}\nafter`;
    expect(textHasSecret(withKey)).toBe(true);
    expect(redactSecretText(withKey)).toBe(`${REDACTED_SECRET}\nafter`);
  });
});
