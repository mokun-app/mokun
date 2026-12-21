import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { IPC_PROTOCOL_VERSION } from "./ipc-server.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../contracts/companion-protocol-version.json", import.meta.url),
    "utf8"
  )
) as { protocolVersion: number };

describe("companion protocol version", () => {
  it("is the number the host reports on /health", () => {
    expect(contract.protocolVersion).toBe(IPC_PROTOCOL_VERSION);
  });
});
