import { describe, expect, it } from "vitest";
import { ReplayRedactor } from "../replay/redaction.js";
import { redactDiagnosticText } from "./diagnostic-redaction.js";

const home = "/Users/alice";
const redact = (text: string): string => redactDiagnosticText(text, { homeDir: home });

describe("redactDiagnosticText", () => {
  it("replaces the home folder, raw and JSON-escaped, and other accounts' folders", () => {
    expect(redact("open /Users/alice/Library/Logs/x.log")).toBe("open ~/Library/Logs/x.log");
    expect(redact("cwd=/Users/alice")).toBe("cwd=~");
    expect(redact("/Users/other/x")).toBe("/Users/<user>/x");
    expect(redact("/home/someone/x and C:\\Users\\Someone\\x")).toBe(
      "/home/<user>/x and C:\\Users\\<user>\\x"
    );
    const winHome = "C:\\Users\\Alice";
    expect(redactDiagnosticText('{"p":"C:\\\\Users\\\\Alice\\\\app"}', { homeDir: winHome })).toBe(
      '{"p":"~\\\\app"}'
    );
  });

  it("removes tokens and API keys in their usual shapes", () => {
    const text = [
      "Authorization: Bearer abcDEF123456.tokenvalue",
      "Authorization: Basic dXNlcjpwYXNzd29yZA==",
      "key sk-proj-AbCdEf0123456789xyz",
      "gh ghp_0123456789abcdefghijklmnopqrstuvwxyzAB",
      "slack xoxb-0123456789-abcdefghij",
      "aws AKIAABCDEFGHIJKLMNOP",
      "GET /v1/models?api_key=0123456789abcdef0123456789abcdef&x=1",
      "https://example.com/hook?token=0a1b2c3d4e5f6a7b8c9d",
      "OPENAI_API_KEY=notarealvalue12345",
      "password: hunter2hunter2",
      'ipc {"authToken":"4f2a9c1de07b4a6f8a3b5c7d9e1f2a3b","port":4101}',
      "clone https://deploy:s3cretPass@git.example.com/repo.git",
      "Cookie: session=abc123; theme=dark"
    ].join("\n");
    const out = redact(text);
    for (const secret of [
      "abcDEF123456",
      "dXNlcjpwYXNzd29yZA",
      "AbCdEf0123456789xyz",
      "ghp_0123",
      "xoxb-0123",
      "AKIAABCDEFGHIJKLMNOP",
      "0123456789abcdef0123456789abcdef",
      "0a1b2c3d4e5f6a7b8c9d",
      "notarealvalue12345",
      "hunter2hunter2",
      "4f2a9c1de07b4a6f8a3b5c7d9e1f2a3b",
      "s3cretPass",
      "session=abc123"
    ]) {
      expect(out, secret).not.toContain(secret);
    }
    expect(out).toContain('"port":4101');
    expect(out).toContain("git.example.com/repo.git");
  });

  it("replaces e-mail addresses and keeps unrelated text", () => {
    expect(redact("signed in as ada@example.com at 08:15, 12 ms")).toBe(
      "signed in as <email> at 08:15, 12 ms"
    );
    expect(redact("[gui-server] session open 412ms")).toBe("[gui-server] session open 412ms");
  });

  it("gives an equal secret the same handle across calls that share a redactor", () => {
    const redactor = new ReplayRedactor();
    const a = redactDiagnosticText("t ghp_0123456789abcdefghijklmnopqrstuvwxyzAB", {
      homeDir: home,
      redactor
    });
    const b = redactDiagnosticText("u ghp_0123456789abcdefghijklmnopqrstuvwxyzAB", {
      homeDir: home,
      redactor
    });
    expect(a.slice(2)).toBe(b.slice(2));
  });
});
