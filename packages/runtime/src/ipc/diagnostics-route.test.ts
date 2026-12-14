import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { serveDiagnosticsExport } from "./diagnostics-route.js";

async function fetchRoute(fromPairedDevice: boolean): Promise<Response> {
  // A throwaway home and log dir, so the bundle never reads this machine's own logs or settings.
  const home = makeTempDirSync("mokun-diag-route-home-");
  const environment = {
    homeDir: home,
    logDir: makeTempDirSync("mokun-diag-route-logs-"),
    env: { HOME: home }
  };
  const server = createServer((_req, res) => {
    void serveDiagnosticsExport({ buildHash: "test-build" }, fromPairedDevice, res, environment);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.close();
  }
}

describe("serveDiagnosticsExport", () => {
  it("refuses a paired phone", async () => {
    expect((await fetchRoute(true)).status).toBe(403);
  });

  it("answers a zip with a filename for the desktop client", async () => {
    const response = await fetchRoute(false);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toMatch(
      /filename="mokun-diagnostics-\d{8}T\d{6}Z\.zip"/
    );
    expect(String.fromCharCode(bytes[0]!, bytes[1]!)).toBe("PK");
  });
});
