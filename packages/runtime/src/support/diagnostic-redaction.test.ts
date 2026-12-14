import { describe, expect, it } from "vitest";
import { ReplayRedactor } from "../replay/redaction.js";
import {
  classifyEndpoint,
  projectLogGroup,
  projectSettingsForDiagnostics,
  redactDiagnosticText
} from "./diagnostic-redaction.js";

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

const group = (...lines: string[]) => ({ ts: Date.parse("2026-10-20T08:00:00.000Z"), lines });
const STAMP = "2026-10-20T08:00:00.000Z pid=7 gui-server:chat";

describe("projectLogGroup", () => {
  it("keeps stamp, module, vocabulary, codes and numeric fields", () => {
    expect(projectLogGroup(group(`${STAMP} [project-knowledge] reconcile done ms=52`))).toBe(
      `${STAMP} [project-knowledge] reconcile done ms=52`
    );
    expect(projectLogGroup(group(`${STAMP} [fetch] request failed ECONNRESET status=502`))).toBe(
      `${STAMP} [fetch] request failed ECONNRESET status=502`
    );
  });

  it("drops prompts, paths, urls, e-mails, keys and titles from free text and fields", () => {
    const line = [
      `${STAMP} [turn] failed: "my mother's diagnosis letter"`,
      'path=/Users/alice/Taxes/report.xlsx title="Divorce notes" url=https://bank.example/acct/42',
      "mail=ada@example.com key=sk-abcdefghijklmnopqrstuvwx1234 reason=default model=gpt-5"
    ].join(" ");
    const out = projectLogGroup(group(line));
    for (const leaked of [
      "mother",
      "diagnosis",
      "alice",
      "Taxes",
      "Divorce",
      "bank",
      "ada",
      "sk-"
    ]) {
      expect(out).not.toContain(leaked);
    }
    expect(out).toContain("reason=default");
    expect(out).toContain("model=gpt-5");
    expect(out).toContain("path=<omitted>");
    expect(out).not.toContain("key=");
  });

  it("counts continuation lines instead of keeping them", () => {
    const out = projectLogGroup(
      group(`${STAMP} [mcp] closed`, "    at run (/Users/alice/app.js:1:1)", "stdout: secret text")
    );
    expect(out).toBe(`${STAMP} [mcp] closed (+2 lines omitted)`);
  });

  it("strips the suffix of a module tag, which can carry a user-chosen server name", () => {
    expect(projectLogGroup(group(`${STAMP} [mcp:my-health-tracker] connect failed`))).toContain(
      "[mcp] connect failed"
    );
  });

  it("projects JSONL records through the same allowlist", () => {
    const out = projectLogGroup(
      group(
        JSON.stringify({
          ts: "2026-10-20T08:00:00.000Z",
          pid: 7,
          role: "gui-server:code",
          tag: "turn",
          msg: "done in the kitchen",
          ms: 40,
          prompt: "write my will",
          cwd: "/Users/alice/p"
        })
      )
    );
    expect(out).toBe(
      "2026-10-20T08:00:00.000Z pid=7 gui-server:code [turn] done in the … ms=40 prompt=<omitted> cwd=<omitted>"
    );
  });

  it("does not trust an unstamped first line", () => {
    expect(projectLogGroup(group("my secret diary"))).not.toContain("diary");
  });
});

describe("projectSettingsForDiagnostics", () => {
  it("keeps numbers, flags and choices; drops text, urls, paths and keys", () => {
    const out = projectSettingsForDiagnostics({
      maxContextTokens: 65536,
      showTokenCounts: true,
      provider: "llamacpp",
      defaultModel: "qwen3-4b-q8_0",
      providerUrl: "http://127.0.0.1:8080/v1",
      preferredName: "Alice",
      aboutUser: "I am a nurse in Lyon",
      sessionPath: "/Users/alice/Documents/chats",
      openAiApiKey: "sk-abcdefghijklmnopqrstuvwx1234",
      customProviders: [{ id: "work", name: "Acme Corp", baseUrl: "https://llm.acme.example/v1" }],
      enabledModels: [
        { provider: "llamacpp", model: "qwen3-4b-q8_0", label: "My private name" },
        { provider: "x", model: "/Users/alice/model.gguf" }
      ]
    });
    expect(JSON.parse(out)).toEqual({
      maxContextTokens: 65536,
      showTokenCounts: true,
      provider: "llamacpp",
      defaultModel: "qwen3-4b-q8_0",
      providerUrlTarget: "loopback",
      customProviders: [{ id: "work", endpoint: "remote" }],
      enabledModels: [{ provider: "llamacpp", model: "qwen3-4b-q8_0" }],
      omittedSettings: 4
    });
    for (const leaked of ["Alice", "nurse", "Acme", "private name", "sk-", "/Users"]) {
      expect(out).not.toContain(leaked);
    }
  });

  it("classifies endpoints without naming them", () => {
    expect(classifyEndpoint("http://localhost:11434")).toBe("loopback");
    expect(classifyEndpoint("http://192.168.1.20:8080/v1")).toBe("private-network");
    expect(classifyEndpoint("https://api.openai.com/v1")).toBe("remote");
  });
});
