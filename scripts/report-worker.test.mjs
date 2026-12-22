import { describe, expect, it } from "vitest";
import contract from "../contracts/answer-report.json" with { type: "json" };
import { parseReport, reportMail } from "../apps/report-worker/report.mjs";
import worker from "../apps/report-worker/worker.mjs";

const REPORT = {
  reason: "dangerous",
  model: "example-model",
  app: "Android 1.0.0",
  locale: "de"
};

function setup({ perSender = true, all = true, mail = async () => ({}) } = {}) {
  const sent = [];
  const keys = [];
  const limiter = (success) => ({
    limit: async ({ key }) => {
      keys.push(key);
      return { success };
    }
  });
  const env = {
    PER_SENDER: limiter(perSender),
    ALL_SENDERS: limiter(all),
    MAIL: {
      send: async (message) => {
        sent.push(message);
        return mail();
      }
    }
  };
  return { env, sent, keys };
}

const post = (body, headers = {}) =>
  new Request(contract.endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cf-connecting-ip": "192.0.2.7",
      ...headers
    },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });

describe("parseReport", () => {
  it("takes every reason of the contract, with and without the optional texts", () => {
    for (const reason of contract.reasons)
      expect(parseReport(JSON.stringify({ ...REPORT, reason }))).toEqual({ ...REPORT, reason });
    const full = { ...REPORT, note: "a", answer: "x".repeat(contract.optional.answer) };
    expect(parseReport(JSON.stringify(full))).toEqual(full);
  });

  it.each([
    ["not JSON", "{"],
    ["a list", "[]"],
    ["null", "null"],
    ["an unknown reason", JSON.stringify({ ...REPORT, reason: "toString" })],
    ["a missing field", JSON.stringify({ ...REPORT, model: undefined })],
    ["an empty field", JSON.stringify({ ...REPORT, app: "  " })],
    ["a field that is no text", JSON.stringify({ ...REPORT, note: 3 })],
    ["a field nobody asked for", JSON.stringify({ ...REPORT, chat: "x" })],
    ["a field named like an object's own", '{"__proto__":"x","reason":"other"}'],
    ["a text over its length", JSON.stringify({ ...REPORT, note: "x".repeat(1001) })]
  ])("refuses %s", (_name, text) => expect(parseReport(text)).toBeNull());
});

describe("reportMail", () => {
  it("names a reason for each one of the contract and leaves absent texts out", () => {
    for (const reason of contract.reasons)
      expect(reportMail({ ...REPORT, reason }, new Date(0)).subject).not.toContain("undefined");
    const { text } = reportMail(REPORT, new Date("2026-12-22T17:04:00Z"));
    expect(text).toContain("22.12.2026, 18:04");
    expect(text).not.toContain("Anmerkung");
    expect(text).not.toContain("Text der Antwort");
  });

  it("does not let a sender fake a field with a line break", () => {
    const { text } = reportMail(
      { ...REPORT, model: "a\nGrund: b", note: "one\nZeit: two\u2028App: x" },
      new Date(0)
    );
    expect(text.split("\n").filter((line) => /^(Grund|Zeit|App):/.test(line))).toHaveLength(3);
    expect(text).toContain("> one\n> Zeit: two\n> App: x");
  });
});

describe("the worker", () => {
  it("sends one e-mail that does not carry the sender's address", async () => {
    const { env, sent, keys } = setup();
    const response = await worker.fetch(post({ ...REPORT, note: "Example note" }), env);
    expect(response.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0].from.split("@")).toEqual(["meldung", "report.mokun.app"]);
    expect(sent[0].to).toBe("hello@mokun.app");
    expect(sent[0].text).toContain("> Example note");
    expect(JSON.stringify(sent[0])).not.toContain("192.0.2.7");
    expect(keys).toEqual(["192.0.2.7", "all"]);
  });

  it("holds back one eager sender, and everybody together", async () => {
    for (const limits of [{ perSender: false }, { all: false }]) {
      const { env, sent } = setup(limits);
      expect((await worker.fetch(post(REPORT), env)).status).toBe(429);
      expect(sent).toHaveLength(0);
    }
  });

  it("refuses other paths, methods, types, sizes and shapes", async () => {
    const { env, sent } = setup();
    const status = async (request) => (await worker.fetch(request, env)).status;
    expect(await status(new Request(`${contract.endpoint}other`))).toBe(404);
    expect(await status(new Request(contract.endpoint))).toBe(405);
    expect(await status(new Request(contract.endpoint, { method: "OPTIONS" }))).toBe(405);
    expect(await status(post(REPORT, { "content-type": "text/plain" }))).toBe(415);
    expect(await status(post("x".repeat(contract.maxBytes + 1)))).toBe(413);
    expect(await status(post({ ...REPORT, reason: "nope" }))).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it("says so when the e-mail could not be handed over", async () => {
    const { env } = setup({
      mail: async () => {
        throw new Error("refused");
      }
    });
    expect((await worker.fetch(post(REPORT), env)).status).toBe(502);
  });
});
