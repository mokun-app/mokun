import { describe, expect, it } from "vitest";

import { StdioMcpClient, withServerStderr } from "./stdio-client.js";

describe("StdioMcpClient connect failure", () => {
  it("says what the server printed before it exited", async () => {
    const client = new StdioMcpClient({
      id: "notes-demo",
      command: process.execPath,
      args: [
        "-e",
        "process.stderr.write('notes-demo: package notes-server is not installed\\n'); process.exit(3)"
      ],
      timeoutMs: 10_000
    });
    await expect(client.connect()).rejects.toThrow(/package notes-server is not installed/);
    expect(client.sdkClient).toBeNull();
  });
});

describe("withServerStderr", () => {
  it("keeps the error object and appends the tail once", () => {
    const error = Object.assign(new Error("Connection closed"), { code: -32000 });
    const out = withServerStderr(error, "  'notes-bin' is not recognized  \n");
    expect(out).toBe(error);
    expect((out as Error).message).toBe("Connection closed: 'notes-bin' is not recognized");
    expect((withServerStderr(error, "'notes-bin' is not recognized") as Error).message).toBe(
      "Connection closed: 'notes-bin' is not recognized"
    );
  });

  it("leaves an error alone when the server printed nothing", () => {
    const error = new Error("Connection closed");
    expect(withServerStderr(error, " \n")).toBe(error);
    expect(error.message).toBe("Connection closed");
  });
});
