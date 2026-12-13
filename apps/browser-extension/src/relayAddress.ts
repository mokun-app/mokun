export type RelayProblem =
  | { kind: "relayMissing" }
  | { kind: "relayInvalid"; url: string }
  | { kind: "relayNotLoopback"; host: string };

const LOOPBACK_HOSTS = ["127.0.0.1", "[::1]"];

export function relayProblem(relayUrl: string | null): RelayProblem | undefined {
  if (!relayUrl) return { kind: "relayMissing" };
  let url: URL;
  try {
    url = new URL(relayUrl);
  } catch {
    return { kind: "relayInvalid", url: relayUrl };
  }
  if (url.protocol !== "ws:") return { kind: "relayInvalid", url: relayUrl };
  if (!LOOPBACK_HOSTS.includes(url.hostname))
    return { kind: "relayNotLoopback", host: url.hostname };
}
