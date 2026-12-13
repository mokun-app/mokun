import {
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { getSecretBlobDir } from "@mokun/core";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Where the Companion keeps its private state: inside the directory the shell sandbox and backups already treat as secret. */
export function companionStateDir(configDir: string): string {
  return path.join(getSecretBlobDir(configDir), "companion");
}

export interface CompanionTls {
  key: string;
  cert: string;
  /** Lowercase hex SHA-256 of the DER certificate; the phone pins this. */
  fingerprint: string;
}

/**
 * @provenance design
 */
const CERT_VALID_DAYS = 3650;
/**
 * @provenance derived
 */
const DAY_MS = 86_400_000;
/**
 * A certificate this close to its end is replaced, so a pin never lapses silently.
 * @provenance design
 */
const CERT_RENEW_BEFORE_MS = 30 * DAY_MS;
const OID_ECDSA_SHA256 = Buffer.from("06082a8648ce3d040302", "hex");
const OID_COMMON_NAME = Buffer.from("0603550403", "hex");
const OID_BASIC_CONSTRAINTS = Buffer.from("551d13", "hex");
const OID_KEY_USAGE = Buffer.from("551d0f", "hex");
const OID_EXT_KEY_USAGE = Buffer.from("551d25", "hex");
const OID_SERVER_AUTH = Buffer.from("06082b06010505070301", "hex");

function der(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  const length =
    body.length < 0x80
      ? Buffer.from([body.length])
      : body.length < 0x100
        ? Buffer.from([0x81, body.length])
        : Buffer.from([0x82, body.length >> 8, body.length & 0xff]);
  return Buffer.concat([Buffer.from([tag]), length, body]);
}

const seq = (...parts: Buffer[]): Buffer => der(0x30, ...parts);

function utcTime(date: Date): Buffer {
  const iso = date.toISOString(); // 2026-11-06T10:20:30.000Z
  const text = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  return der(0x17, Buffer.from(text, "ascii"));
}

function extension(oid: Buffer, value: Buffer): Buffer {
  return seq(der(0x06, oid), der(0x01, Buffer.from([0xff])), der(0x04, value));
}

/**
 * Minimal X.509 v3 self-signed certificate (ECDSA P-256 / SHA-256) built from
 * `node:crypto` alone; the standard library cannot mint certificates.
 */
function createSelfSignedCertificate(now: Date): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const serial = randomBytes(16);
  serial[0] = (serial[0]! & 0x7f) | 0x01;
  const name = seq(der(0x31, seq(OID_COMMON_NAME, der(0x0c, Buffer.from("Mokun Companion")))));
  const signatureAlgorithm = seq(OID_ECDSA_SHA256);
  const extensions = der(
    0xa3,
    seq(
      extension(OID_BASIC_CONSTRAINTS, seq()),
      extension(OID_KEY_USAGE, Buffer.from([0x03, 0x02, 0x07, 0x80])),
      extension(OID_EXT_KEY_USAGE, seq(OID_SERVER_AUTH))
    )
  );
  const tbs = seq(
    Buffer.from("a003020102", "hex"),
    der(0x02, serial),
    signatureAlgorithm,
    name,
    seq(utcTime(now), utcTime(new Date(now.getTime() + CERT_VALID_DAYS * DAY_MS))),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    extensions
  );
  const signature = sign("sha256", tbs, privateKey);
  const certificate = seq(tbs, signatureAlgorithm, der(0x03, Buffer.from([0x00]), signature));
  const body = certificate
    .toString("base64")
    .replace(/(.{64})/g, "$1\n")
    .trimEnd();
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`
  };
}

export function certificateFingerprint(certPem: string): string {
  return createHash("sha256").update(new X509Certificate(certPem).raw).digest("hex");
}

function readStoredTls(keyFile: string, certFile: string, now: Date): CompanionTls | null {
  try {
    const key = readFileSync(keyFile, "utf8");
    const cert = readFileSync(certFile, "utf8");
    const parsed = new X509Certificate(cert);
    if (new Date(parsed.validTo).getTime() - now.getTime() < CERT_RENEW_BEFORE_MS) return null;
    if (!parsed.checkPrivateKey(createPrivateKey(key))) return null;
    return { key, cert, fingerprint: certificateFingerprint(cert) };
  } catch (error) {
    noteSuppressedError("companion-tls.readStoredTls", error, "probe");
    return null;
  }
}

/**
 * The Mac's TLS identity for the Companion: generated once, kept 0600, reused
 * across restarts so paired phones keep their pin. Replacing it (deleting the
 * files, or expiry) means every phone has to pair again.
 */
export function loadOrCreateCompanionTls(configDir: string, now: Date = new Date()): CompanionTls {
  const dir = companionStateDir(configDir);
  const keyFile = path.join(dir, "tls-key.pem");
  const certFile = path.join(dir, "tls-cert.pem");
  if (existsSync(keyFile) && existsSync(certFile)) {
    const stored = readStoredTls(keyFile, certFile, now);
    if (stored) return stored;
  }
  const created = createSelfSignedCertificate(now);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(keyFile, created.key, { mode: 0o600 });
  chmodSync(keyFile, 0o600);
  writeFileSync(certFile, created.cert, { mode: 0o644 });
  return { ...created, fingerprint: certificateFingerprint(created.cert) };
}
