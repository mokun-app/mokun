/**
 * The model catalogs `ModelDiscoveryService` keeps across restarts: one JSON
 * file in the config dir, keyed by provider id and the base URL it was listed
 * from. Only what rebuilds a `ProviderModel` list plus the last attempt is
 * stored — never credentials or headers. An unreadable file is an empty cache.
 * A hosted gateway's authenticated serving descriptor rides on its row, so the
 * window and capabilities it reported outlive the process as long as the
 * catalog does.
 */

import { readFileSync } from "node:fs";

import type { ProviderModel } from "../provider/openai-provider-types.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorCode } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { listingFacts } from "./model-listing-facts.js";
import {
  SERVING_CONFIDENCES,
  SERVING_DISCOVERY_SOURCES,
  SERVING_IDENTITY_STATUSES,
  type ServingEvidence,
  type ServingModelDescriptor
} from "./serving-model-discovery.js";

const SCHEMA_VERSION = 1;

export interface PersistedCatalog {
  baseUrl: string;
  models: ProviderModel[];
  fetchedAt: number | null;
  etag?: string;
  lastCheckedAt: number | null;
  lastError: string | null;
  /** The last attempt was a 401/403; absent when it was not. */
  authRejected?: true;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function oneOf<T extends string>(list: readonly T[], value: unknown): T | undefined {
  return list.find((item) => item === value);
}

function parseEvidence<T>(
  value: unknown,
  isValue: (item: unknown) => item is T
): ServingEvidence<T> | null {
  const record = asRecord(value);
  const source = oneOf(SERVING_DISCOVERY_SOURCES, record?.source);
  const confidence = oneOf(SERVING_CONFIDENCES, record?.confidence);
  if (!record || !source || !confidence) return null;
  if (record.status === "not-reported") return { status: "not-reported", source, confidence };
  if (record.status !== "reported" || !isValue(record.value)) return null;
  return { status: "reported", source, confidence, value: record.value };
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);

/**
 * A persisted descriptor back into the registry shape, or null when any part is
 * unreadable. `toolCallDialect` is not kept: only servers that expose a chat
 * template report it, and those are local, never restored.
 */
function parseServingDescriptor(value: unknown): ServingModelDescriptor | null {
  const row = asRecord(value);
  const identity = asRecord(row?.identity);
  const fingerprint = asRecord(row?.fingerprint);
  const capabilities = asRecord(row?.capabilities);
  const source = oneOf(SERVING_DISCOVERY_SOURCES, row?.source);
  const identityStatus = oneOf(SERVING_IDENTITY_STATUSES, identity?.status);
  const identityConfidence = oneOf(SERVING_CONFIDENCES, identity?.confidence);
  const fingerprintSource = oneOf(SERVING_DISCOVERY_SOURCES, fingerprint?.source);
  const architecture = parseEvidence(row?.architecture, isString);
  const displayName = parseEvidence(row?.displayName, isString);
  const quantization = parseEvidence(row?.quantization, isString);
  const parameterCount = parseEvidence(row?.parameterCount, isString);
  const modelDigest = parseEvidence(row?.modelDigest, isString);
  const contextTokens = parseEvidence(row?.contextTokens, isNumber);
  const vision = parseEvidence(capabilities?.vision, isBoolean);
  const toolUse = parseEvidence(capabilities?.toolUse, isBoolean);
  const reasoning = parseEvidence(capabilities?.reasoning, isBoolean);
  const modalities = parseEvidence(row?.modalities, isStringList);
  const templateFingerprint = parseEvidence(row?.templateFingerprint, isString);
  const modelPathHint = parseEvidence(row?.modelPathHint, isString);
  const activeInstanceId = parseEvidence(row?.activeInstanceId, isString);
  if (
    !row ||
    typeof row.requestedModelId !== "string" ||
    !row.requestedModelId.trim() ||
    !source ||
    !identityStatus ||
    !identityConfidence ||
    typeof identity?.evidence !== "string" ||
    !fingerprintSource ||
    typeof fingerprint?.fingerprint !== "string" ||
    fingerprint.algorithm !== "sha256" ||
    fingerprint.version !== 1 ||
    !architecture ||
    !displayName ||
    !quantization ||
    !parameterCount ||
    !modelDigest ||
    !contextTokens ||
    !vision ||
    !toolUse ||
    !reasoning ||
    !modalities ||
    !templateFingerprint ||
    !modelPathHint ||
    !activeInstanceId
  ) {
    return null;
  }
  return {
    requestedModelId: row.requestedModelId,
    ...(typeof row.observedModelId === "string" ? { observedModelId: row.observedModelId } : {}),
    identity: {
      status: identityStatus,
      confidence: identityConfidence,
      evidence: identity.evidence
    },
    source,
    fingerprint: {
      fingerprint: fingerprint.fingerprint,
      algorithm: "sha256",
      version: 1,
      source: fingerprintSource
    },
    architecture,
    displayName,
    quantization,
    parameterCount,
    modelDigest,
    contextTokens,
    capabilities: { vision, toolUse, reasoning },
    modalities,
    templateFingerprint,
    modelPathHint,
    activeInstanceId
  };
}

function parseModel(value: unknown): ProviderModel | null {
  const facts = listingFacts(value);
  if (!facts) return null;
  const row = value as Record<string, unknown>;
  const serving = parseServingDescriptor(row.serving);
  return {
    ...facts,
    ...(serving ? { serving } : {}),
    ...(typeof row.object === "string" ? { object: row.object } : {}),
    ...(typeof row.created === "number" ? { created: row.created } : {}),
    ...(typeof row.ownedBy === "string" ? { ownedBy: row.ownedBy } : {})
  };
}

function parseCatalog(value: unknown): PersistedCatalog | null {
  const record = asRecord(value);
  if (!record || typeof record.baseUrl !== "string" || !Array.isArray(record.models)) return null;
  return {
    baseUrl: record.baseUrl,
    models: record.models.flatMap((model) => parseModel(model) ?? []),
    fetchedAt: finiteOrNull(record.fetchedAt),
    ...(typeof record.etag === "string" && record.etag ? { etag: record.etag } : {}),
    lastCheckedAt: finiteOrNull(record.lastCheckedAt),
    lastError: typeof record.lastError === "string" ? record.lastError : null,
    ...(record.authRejected === true ? { authRejected: true as const } : {})
  };
}

export function parseCatalogFile(raw: unknown): Map<string, PersistedCatalog> {
  const catalogs = new Map<string, PersistedCatalog>();
  const file = asRecord(raw);
  const providers = asRecord(file?.providers);
  if (file?.schemaVersion !== SCHEMA_VERSION || !providers) return catalogs;
  for (const [provider, value] of Object.entries(providers)) {
    const catalog = parseCatalog(value);
    if (catalog) catalogs.set(provider, catalog);
  }
  return catalogs;
}

export function loadCatalogFile(filePath: string): Map<string, PersistedCatalog> {
  try {
    return parseCatalogFile(JSON.parse(readFileSync(filePath, "utf8")));
  } catch (error) {
    if (unknownErrorCode(error) !== "ENOENT") {
      noteSuppressedError("provider-catalog-disk-cache.load", error, "best-effort");
    }
    return new Map();
  }
}

export function saveCatalogFile(filePath: string, catalogs: Map<string, PersistedCatalog>): void {
  try {
    const providers = Object.fromEntries(catalogs);
    writeFileAtomic(filePath, JSON.stringify({ schemaVersion: SCHEMA_VERSION, providers }), {
      durable: false
    });
  } catch (error) {
    noteSuppressedError("provider-catalog-disk-cache.save", error, "best-effort");
  }
}

/** A listing row cut to the fields a `ProviderModel` declares plus the facts the serving probes read. */
export function persistedModel(model: ProviderModel): ProviderModel {
  return parseModel(model) ?? { id: model.id };
}
