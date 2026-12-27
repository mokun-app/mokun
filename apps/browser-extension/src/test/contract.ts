import { readFileSync } from "node:fs";

// The wire to the runtime's relay; the runtime asserts the same file from its side.
export const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/browser-extension.json", import.meta.url), "utf8")
) as {
  protocolVersion: number;
  connectPage: { path: string; params: Record<string, string> };
  commands: string[];
  events: string[];
  pairing: { event: string; param: string; order: string[] };
  pageMessages: string[];
  userErrorKeys: string[];
  tabGroup: {
    defaultTitle: string;
    defaultColor: string;
    orphanColor: string;
    allowedColors: string[];
  };
  closeReasons: { userDisconnected: string };
  refusedCdpMethods: string[];
  tokenProofVector: { token: string; relayUrl: string; proof: string };
};
