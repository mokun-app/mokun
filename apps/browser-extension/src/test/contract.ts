import { readFileSync } from "node:fs";
import path from "node:path";

// The wire to the runtime's relay; the runtime asserts the same file from its side.
export const contract = JSON.parse(
  readFileSync(
    path.join(import.meta.dirname, "../../../../contracts/browser-extension.json"),
    "utf8"
  )
) as {
  protocolVersion: number;
  connectPage: { path: string; params: Record<string, string> };
  commands: string[];
  events: string[];
  pairing: { event: string; param: string; order: string[] };
  pageMessages: string[];
  userErrorMessages: Record<string, string>;
  tabGroup: {
    defaultTitle: string;
    defaultColor: string;
    orphanColor: string;
    allowedColors: string[];
    numberedTitles: string[];
  };
  closeReasons: { userDisconnected: string };
  refusedCdpMethods: string[];
  tokenProofVector: { token: string; relayUrl: string; proof: string };
};
