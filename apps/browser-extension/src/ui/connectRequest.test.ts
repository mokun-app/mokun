import { describe, expect, it } from "vitest";
import { parseConnectRequest } from "./connectRequest";

const RELAY = "ws://127.0.0.1:4001/relay-path";

function query(params: Record<string, string>): string {
  return "?" + new URLSearchParams(params).toString();
}

describe("parseConnectRequest", () => {
  it("reads the parameters that the relay passes", () => {
    const result = parseConnectRequest(
      query({
        mcpRelayUrl: RELAY,
        protocolVersion: "2",
        client: JSON.stringify({ name: "Mokun" }),
        tabGroupTitle: "Mokun",
        tabGroupColor: "orange",
        background: "true",
        tokenProof: "proof-value"
      })
    );
    expect(result).toEqual({
      request: {
        relayUrl: RELAY,
        clientName: "Mokun",
        tabGroup: { title: "Mokun", color: "orange" },
        background: true,
        tokenProof: "proof-value"
      }
    });
  });

  it("takes an IPv6 loopback relay", () => {
    const result = parseConnectRequest(
      query({ mcpRelayUrl: "ws://[::1]:4001/x", protocolVersion: "2" })
    );
    expect(result).toHaveProperty("request");
  });

  it("makes a tab group without title or color, and none for tabGroup=false", () => {
    const base = { mcpRelayUrl: RELAY, protocolVersion: "2" };
    expect(parseConnectRequest(query(base))).toMatchObject({ request: { tabGroup: {} } });
    const ungrouped = parseConnectRequest(query({ ...base, tabGroup: "false" }));
    expect(ungrouped).not.toHaveProperty("request.tabGroup");
  });

  it("names the client Mokun when its label is missing or malformed", () => {
    const base = { mcpRelayUrl: RELAY, protocolVersion: "2" };
    expect(parseConnectRequest(query(base))).toMatchObject({ request: { clientName: "Mokun" } });
    expect(parseConnectRequest(query({ ...base, client: "{broken" }))).toMatchObject({
      request: { clientName: "Mokun" }
    });
  });

  it.each([
    ["a missing relay", {}, { kind: "relayMissing" }],
    ["a relay that is not a URL", { mcpRelayUrl: "relay" }, { kind: "relayInvalid", url: "relay" }],
    [
      "a relay on another host",
      { mcpRelayUrl: "ws://192.168.1.5:4001/x" },
      { kind: "relayNotLoopback", host: "192.168.1.5" }
    ],
    [
      "a relay on localhost",
      { mcpRelayUrl: "ws://localhost:4001/x" },
      { kind: "relayNotLoopback", host: "localhost" }
    ],
    [
      "a relay that is not a WebSocket",
      { mcpRelayUrl: "http://127.0.0.1:4001/x" },
      { kind: "relayInvalid", url: "http://127.0.0.1:4001/x" }
    ]
  ])("refuses %s", (_name, params, problem) => {
    expect(parseConnectRequest(query({ protocolVersion: "2", ...params }))).toEqual({ problem });
  });

  it("refuses a protocol version that is newer or older than the extension speaks", () => {
    const base = { mcpRelayUrl: RELAY };
    expect(parseConnectRequest(query({ ...base, protocolVersion: "3" }))).toEqual({
      problem: { kind: "protocolTooNew" }
    });
    expect(parseConnectRequest(query({ ...base, protocolVersion: "1" }))).toEqual({
      problem: { kind: "protocolTooOld" }
    });
    expect(parseConnectRequest(query(base))).toEqual({ problem: { kind: "protocolTooOld" } });
  });
});
