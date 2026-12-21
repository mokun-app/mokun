/**
 * The Companion's door: per-device tokens behind a pinned-certificate TLS
 * listener, and the routes that pair, list and revoke devices. The IPC server
 * only asks this contract; the CLI owns the stores behind it.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { RuntimeWakeQueue } from "./companion-registry.js";
import { answerJson } from "./ipc-crash-boundary.js";
import { isLoopbackPeer, type IpcAuthThrottle } from "./ipc-auth-throttle.js";
import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

/** What a phone says it is; the pairing body's other values are dropped, never stored. */
export type CompanionPlatform = "ios" | "android";

export function parseCompanionPlatform(raw: unknown): CompanionPlatform | undefined {
  return raw === "ios" || raw === "android" ? raw : undefined;
}

export interface CompanionDevice {
  id: string;
  name: string;
  /** Absent on devices paired before the phone said what it is. */
  platform?: CompanionPlatform;
  /** Unix ms. */
  createdAt: number;
  /** Unix ms of the last authenticated request; null before the first one. */
  lastSeenAt: number | null;
}

export interface CompanionAccess {
  tls: { key: string; cert: string };
  /** Lowercase hex SHA-256 of the DER certificate: what the pairing link pins. */
  fingerprint: string;
  /** The device behind a presented token; null when unknown or revoked. */
  authenticate(token: string): { id: string; name: string } | null;
  /** One-time exchange of a pairing code for a device token; null when the code is wrong, spent or expired. */
  redeemPairing(
    code: string,
    deviceName: string,
    platform?: CompanionPlatform
  ): { device: CompanionDevice; token: string } | null;
  createPairing(): { code: string; expiresAt: number };
  listDevices(): CompanionDevice[];
  revokeDevice(id: string): boolean;
  /** The Mac's "Allow code chats from the iPhone": read per request, so a toggle is live. Default on. */
  allowCodeChats(): boolean;
  setAllowCodeChats(allow: boolean): void;
  /** Runtimes the phone needs started; the Mac app drains it through `GET /api/companion/wake`. */
  runtimeWake: RuntimeWakeQueue;
}

/** Who sent a request, as the IPC server resolved it. */
export type IpcClientIdentity =
  { kind: "device"; id: string; name: string } | { kind: "admin" } | { kind: "shared" };

export const COMPANION_PAIR_PATH = "/pair";
export const COMPANION_PAIRING_PATH = "/api/companion/pairing";
export const COMPANION_DEVICES_PATH = "/api/companion/devices";
export const COMPANION_REVOKE_PATH = "/api/companion/devices/revoke";
export const COMPANION_SETTINGS_PATH = "/api/companion/settings";
export const COMPANION_WAKE_PATH = "/api/companion/wake";
/** The device behind the token signs itself out; the id is never a parameter. */
export const COMPANION_REVOKE_SELF_METHOD = "revokeOwnDevice";
/** The Mac hands this runtime its provider keys; the phone's method gate never lets it reconfigure. */

/**
 * How long one wake poll waits before answering empty; under the Mac client's request timeout.
 * @provenance design
 */
export const WAKE_POLL_CAP_MS = 25_000;

/**
 * Pairing, device-name and revoke bodies are a few dozen bytes.
 * @provenance cap
 */
const MAX_BODY_BYTES = 4096;
/**
 * @provenance design
 */
const MAX_DEVICE_NAME_LENGTH = 48;
const FALLBACK_DEVICE_NAME = "Phone";

/** Methods a phone uses to grant the agent more power; each is logged with the device. */
export const COMPANION_APPROVAL_METHODS: ReadonlySet<string> = new Set([
  "resolvePermission",
  "setApprovalMode",
  "addAllowedCommands",
  "allowMcpTools"
]);

/** What the Mac shows beside the phone's name: the method and the decision it carried. */
export function approvalAuditDetail(method: string, params: unknown): string {
  const input = isRecord(params) ? params : {};
  if (method === "resolvePermission") {
    return `${method} ${input.allowed === true ? "allowed" : "denied"}`;
  }
  if (method === "addAllowedCommands" || method === "allowMcpTools") return method;
  return typeof input.mode === "string" ? `${method} ${input.mode}` : method;
}

/**
 * The link a QR code carries: where to connect, the one-time code, the
 * certificate to pin and when the code stops working.
 */
export function buildPairingLink(input: {
  url: string;
  code: string;
  fingerprint: string;
  expiresAt: number;
  /** Other origins of the same listener (tailnet, second NIC), tried after `url`. */
  alternates?: readonly string[] | undefined;
}): string {
  const query = new URLSearchParams({
    url: input.url,
    code: input.code,
    fp: input.fingerprint,
    exp: String(input.expiresAt)
  });
  for (const alt of input.alternates ?? []) if (alt !== input.url) query.append("alt", alt);
  return `mokun-companion://pair?${query.toString()}`;
}

export function sanitizeDeviceName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/\p{C}/gu, "").trim() : "";
  if (text.length === 0) return FALLBACK_DEVICE_NAME;
  return text.slice(0, graphemeCutIndex(text, MAX_DEVICE_NAME_LENGTH));
}

/** Time a client has to deliver a small JSON body. @provenance design */
const BODY_READ_TIMEOUT_MS = 10_000;

/** Request headers on the companion listener. @provenance design */
export const COMPANION_HEADERS_TIMEOUT_MS = 15_000;
/** The whole request, uploads included. @provenance design */
export const COMPANION_REQUEST_TIMEOUT_MS = 120_000;

async function collectBody(req: IncomingMessage): Promise<Buffer[] | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return chunks;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), BODY_READ_TIMEOUT_MS);
  });
  const chunks = await Promise.race([collectBody(req), expired]).finally(() => clearTimeout(timer));
  if (!chunks) {
    req.destroy();
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return isRecord(parsed) ? parsed : null;
  } catch (error) {
    noteSuppressedError("companion-access.readJsonBody", error, "probe");
    return null;
  }
}

/**
 * `POST /pair`: the one route reachable without a token. A wrong code counts
 * as a failed auth for the peer address, so guessing is throttled the same
 * way token guessing is.
 */
export async function handlePairRequest(
  access: CompanionAccess,
  throttle: IpcAuthThrottle,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const remote = req.socket?.remoteAddress ?? "unknown";
  if (!isLoopbackPeer(remote) && throttle.isLockedOut(remote)) {
    answerJson(res, 429, { error: "Too many failed auth attempts" });
    return;
  }
  const body = await readJsonBody(req);
  const code = typeof body?.code === "string" ? body.code : "";
  const redeemed =
    code.length > 0
      ? access.redeemPairing(
          code,
          sanitizeDeviceName(body?.name),
          parseCompanionPlatform(body?.platform)
        )
      : null;
  const verdict = throttle.check(remote, redeemed !== null);
  if (verdict === "locked_out") {
    answerJson(res, 429, { error: "Too many failed auth attempts" });
    return;
  }
  if (!redeemed) {
    answerJson(res, 401, { error: "Pairing code is wrong, used or expired" });
    return;
  }
  answerJson(res, 200, {
    deviceId: redeemed.device.id,
    name: redeemed.device.name,
    token: redeemed.token
  });
}

/**
 * Pairing offers, the device list and revocation: for the Mac app that
 * launched this runtime (its per-start token, from this machine only).
 * Returns false when the path is not one of these routes.
 */
export async function handleCompanionAdminRoute(
  access: CompanionAccess,
  ctx: {
    req: IncomingMessage;
    res: ServerResponse;
    pathname: string;
    identity: IpcClientIdentity;
    onRevoked: (deviceId: string) => void;
    /** Every origin the listener answers on, for the alternates in a pairing link. */
    endpoints?: () => Promise<string[]>;
  }
): Promise<boolean> {
  const { req, res, pathname, identity } = ctx;
  const isAdminRoute =
    pathname === COMPANION_PAIRING_PATH ||
    pathname === COMPANION_DEVICES_PATH ||
    pathname === COMPANION_REVOKE_PATH ||
    pathname === COMPANION_SETTINGS_PATH ||
    pathname === COMPANION_WAKE_PATH;
  if (!isAdminRoute) return false;
  const local = isLoopbackPeer(req.socket?.remoteAddress ?? "unknown");
  if (identity.kind !== "admin" || !local) {
    answerJson(res, 403, { error: "Only the Mac app may manage companion devices" });
    return true;
  }
  if (pathname === COMPANION_DEVICES_PATH && req.method === "GET") {
    answerJson(res, 200, { devices: access.listDevices(), fingerprint: access.fingerprint });
    return true;
  }
  if (pathname === COMPANION_WAKE_PATH && req.method === "GET") {
    const gone = new AbortController();
    res.once("close", () => gone.abort());
    const requests = await access.runtimeWake.take(WAKE_POLL_CAP_MS, gone.signal);
    if (!gone.signal.aborted) answerJson(res, 200, { requests });
    return true;
  }
  if (pathname === COMPANION_SETTINGS_PATH && req.method === "GET") {
    answerJson(res, 200, { allowCodeChats: access.allowCodeChats() });
    return true;
  }
  if (req.method !== "POST") {
    answerJson(res, 405, { error: "Method not allowed" });
    return true;
  }
  const body = await readJsonBody(req);
  if (pathname === COMPANION_SETTINGS_PATH) {
    if (typeof body?.allowCodeChats !== "boolean") {
      answerJson(res, 400, { error: "allowCodeChats must be a boolean" });
      return true;
    }
    access.setAllowCodeChats(body.allowCodeChats);
    answerJson(res, 200, { allowCodeChats: access.allowCodeChats() });
    return true;
  }
  if (pathname === COMPANION_PAIRING_PATH) {
    const url = typeof body?.url === "string" ? body.url : "";
    if (!/^https:\/\/[^\s/?#]+$/.test(url)) {
      answerJson(res, 400, { error: "url must be an https origin" });
      return true;
    }
    const offer = access.createPairing();
    const link = buildPairingLink({
      url,
      ...offer,
      fingerprint: access.fingerprint,
      alternates: await ctx.endpoints?.()
    });
    answerJson(res, 200, { link, expiresAt: offer.expiresAt, fingerprint: access.fingerprint });
    return true;
  }
  const id = typeof body?.id === "string" ? body.id : "";
  const revoked = access.revokeDevice(id);
  if (revoked) ctx.onRevoked(id);
  answerJson(res, 200, { revoked });
  return true;
}
