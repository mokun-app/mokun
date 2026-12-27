/** What stands in front of every route: CORS headers, the pairing door, token check, URL parse. */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { IpcError } from "./browser.js";
import { HOST_TIME_ZONE_HEADER, noteHostTimeZone } from "../agent/agent-runs/host-time-zone.js";
import {
  COMPANION_PAIR_PATH,
  handlePairRequest,
  type CompanionAccess,
  type IpcClientIdentity
} from "./companion-access.js";
import type { IpcAuthThrottle } from "./ipc-auth-throttle.js";
import type { RuntimeLifecyclePort } from "./runtime-lifecycle-port.js";
import { answerJson, parseRequestUrl } from "./ipc-crash-boundary.js";
import { IPC_OBSERVING_ROUTES } from "./method-risk-map.js";

export interface IpcRequestGate {
  companionAccess: CompanionAccess | undefined;
  authThrottle: IpcAuthThrottle;
  /** Told of every admitted request that uses the runtime, until its response closed. */
  lifecycle?: RuntimeLifecyclePort | undefined;
  identify(candidate: unknown, remote: string): IpcClientIdentity | null;
}

export type IpcRequestAdmission =
  | { admitted: true; url: URL; identity: IpcClientIdentity }
  | { admitted: false; answered: void | Promise<void> };

/** Answers a request that goes no further; otherwise says where it goes and who sent it. */
export function admitIpcRequest(
  gate: IpcRequestGate,
  req: IncomingMessage,
  res: ServerResponse
): IpcRequestAdmission {
  // CORS: omit Allow-Origin — deny cross-origin browser access by omission.
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Mokun-Token, X-Mokun-Ui-Locale, X-Mokun-Time-Zone, X-Mokun-View"
  );

  if (req.method === "OPTIONS") {
    res.writeHead(200);
    res.end();
    return { admitted: false, answered: undefined };
  }

  if (gate.companionAccess && req.method === "POST" && req.url === COMPANION_PAIR_PATH) {
    const answered = handlePairRequest(gate.companionAccess, gate.authThrottle, req, res);
    return { admitted: false, answered };
  }

  // Validate the token on every other non-OPTIONS request.
  const remote = req.socket?.remoteAddress ?? "unknown";
  const identity = gate.identify(req.headers["x-mokun-token"], remote);
  const verdict = gate.authThrottle.check(remote, identity !== null);
  if (verdict === "locked_out") {
    answerJson(res, 429, { error: "Too many failed auth attempts" });
    return { admitted: false, answered: undefined };
  }
  if (verdict === "unauthorized") {
    answerJson(res, 401, { error: "Unauthorized" });
    return { admitted: false, answered: undefined };
  }

  // A companion is another machine: only this host's own clients report its zone.
  if (identity?.kind !== "device") noteHostTimeZone(req.headers[HOST_TIME_ZONE_HEADER]);
  const url = parseRequestUrl(req.url);
  if (!url) {
    answerJson(res, 400, { error: "Bad request URL" });
    return { admitted: false, answered: undefined };
  }
  if (gate.lifecycle?.ending()) {
    refuseEnding(res);
    return { admitted: false, answered: undefined };
  }
  if (!IPC_OBSERVING_ROUTES.has(url.pathname)) {
    const answered = gate.lifecycle?.requestStarted();
    if (answered) res.once("close", answered);
  }
  return { admitted: true, url, identity: identity ?? { kind: "shared" } };
}

/** Nothing of the request ran: the client gets a runtime again (`runtime ensure`) and retries. */
function refuseEnding(res: ServerResponse): void {
  const error: IpcError = {
    code: 503,
    message: "This runtime is shutting down",
    reason: "runtime_ending"
  };
  answerJson(res, 503, { id: "unknown", error });
}
