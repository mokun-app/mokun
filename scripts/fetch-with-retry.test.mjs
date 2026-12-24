import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { fetchWithRetry, readBytes } from "./lib/fetch-with-retry.mjs";

let server;
afterEach(() => server?.close());

/** A real server that gives one answer per request, the last one for the rest. */
async function serve(...answers) {
  let asked = 0;
  server = createServer((_request, response) => {
    answers[Math.min(asked++, answers.length - 1)](response);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/file`, asked: () => asked };
}

const status =
  (code, headers = {}) =>
  (response) =>
    response.writeHead(code, headers).end();
const text = (body) => (response) => response.end(body);
const brokenOff = (response) => {
  response.writeHead(200, { "content-length": "100" });
  response.write("half a fi", () => response.destroy());
};

function recorded() {
  const waits = [];
  return { waits, options: { wait: async (ms) => void waits.push(ms), log: () => {} } };
}

describe("fetchWithRetry", () => {
  it("tries again after a passing fault of the server", async () => {
    const { url, asked } = await serve(status(503), status(429), text("whole"));
    const { waits, options } = recorded();
    expect(String(await fetchWithRetry(url, readBytes, options))).toBe("whole");
    expect(asked()).toBe(3);
    expect(waits).toEqual([2_000, 8_000]);
  });

  it("starts anew when the line breaks in the middle of a file", async () => {
    const { url, asked } = await serve(brokenOff, text("whole"));
    expect(String(await fetchWithRetry(url, readBytes, recorded().options))).toBe("whole");
    expect(asked()).toBe(2);
  });

  it("gives up with the server's answer when the fault stays", async () => {
    const { url, asked } = await serve(status(503));
    await expect(fetchWithRetry(url, readBytes, recorded().options)).rejects.toThrow(/HTTP 503/);
    expect(asked()).toBe(4);
  });

  it("waits as long as the server asks, up to its own longest wait", async () => {
    const { url } = await serve(
      status(429, { "retry-after": "5" }),
      status(429, { "retry-after": "3600" }),
      text("whole")
    );
    const { waits, options } = recorded();
    await fetchWithRetry(url, readBytes, options);
    expect(waits).toEqual([5_000, 30_000]);
  });

  it("fails at once on a missing file and on an error of the reader", async () => {
    const missing = await serve(status(404));
    const { waits, options } = recorded();
    await expect(fetchWithRetry(missing.url, readBytes, options)).rejects.toThrow(/HTTP 404/);
    const full = async () => {
      throw new Error("ENOSPC: no space left on device");
    };
    server.close();
    const { url } = await serve(text("whole"));
    await expect(fetchWithRetry(url, full, options)).rejects.toThrow(/ENOSPC/);
    expect(waits).toEqual([]);
  });

  it("does not wait for a computer without network", async () => {
    const { waits, options } = recorded();
    const offline = async () => {
      throw new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } });
    };
    await expect(
      fetchWithRetry("https://files.example.test/a", readBytes, { ...options, fetchImpl: offline })
    ).rejects.toThrow(/fetch failed/);
    expect(waits).toEqual([]);
  });
});
