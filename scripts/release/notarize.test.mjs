import { describe, expect, it } from "vitest";
import { notarize } from "./notarize.mjs";

const json = (value) => ({ status: 0, stdout: JSON.stringify(value), stderr: "" });
const crashed = { status: null, signal: "SIGBUS", stdout: "", stderr: "" };
const offline = {
  status: 1,
  stdout: "",
  stderr: "Error: The Internet connection appears offline."
};

/** Runs `notarize` against scripted answers per subcommand; the last one repeats. */
async function run(script) {
  const calls = [];
  const lines = [];
  let clock = 0;
  const tool = (args) => {
    calls.push(args[0]);
    const answers = script[args[0]];
    return answers.length > 1 ? answers.shift() : answers[0];
  };
  const outcome = await notarize({
    file: "/build/Mokun.zip",
    credentials: ["--keychain-profile", "example"],
    tool,
    wait: async (ms) => void (clock += ms),
    now: () => clock,
    log: (line) => lines.push(line)
  }).catch((error) => error);
  return { outcome, calls, log: lines.join("\n") };
}

describe("notarize", () => {
  it("asks until Apple accepts the file", async () => {
    const { outcome, calls } = await run({
      submit: [json({ id: "a1" })],
      info: [json({ status: "In Progress" }), json({ status: "Accepted" })]
    });
    expect(outcome).toBe("a1");
    expect(calls).toEqual(["submit", "info", "info"]);
  });

  it("outlives a crash and a lost network while it waits, without a second upload", async () => {
    const { outcome, calls, log } = await run({
      submit: [json({ id: "a1" })],
      info: [crashed, offline, json({ status: "Accepted" })]
    });
    expect(outcome).toBe("a1");
    expect(calls.filter((call) => call === "submit")).toHaveLength(1);
    expect(log).toContain("SIGBUS");
    expect(log).toContain("offline");
  });

  it("uploads again after a failed upload, and gives up after the third", async () => {
    const recovered = await run({
      submit: [crashed, json({ id: "b2" })],
      info: [json({ status: "Accepted" })]
    });
    expect(recovered.outcome).toBe("b2");
    const failed = await run({ submit: [offline], info: [] });
    expect(failed.outcome).toBeInstanceOf(Error);
    expect(failed.calls).toEqual(["submit", "submit", "submit"]);
  });

  it("stops at a refusal and shows Apple's log", async () => {
    const { outcome, log } = await run({
      submit: [json({ id: "a1" })],
      info: [json({ status: "Invalid" })],
      log: [{ status: 0, stdout: "The signature is invalid.", stderr: "" }]
    });
    expect(outcome.message).toContain("Invalid");
    expect(log).toContain("The signature is invalid.");
  });

  it("does not wait for ever", async () => {
    const { outcome } = await run({ submit: [json({ id: "a1" })], info: [offline] });
    expect(outcome.message).toContain("after an hour");
  });
});
