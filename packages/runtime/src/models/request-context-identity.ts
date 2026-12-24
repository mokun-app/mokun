export interface RequestContextIdentity {
  provider: string;
  endpointDialect: string;
  modelId: string;
  messageDialect: string;
  toolDialect: string;
  reasoningDialect: string;
  systemControlPolicy: string;
  toolSchemaVersion: number;
  servedContextLimit?: number;
}

/** Serving identity shared by process-local learned capability caches. */
export interface ServingCapabilityIdentity {
  provider?: string;
  endpointUrl?: string;
  /** Include only when supplied by the serving stack; never infer these. */
  templateFingerprint?: string;
  instanceFingerprint?: string;
}

/** Stable endpoint/provider/model boundary for learned serving capabilities. */
export function servingCapabilityIdentityKey(
  modelId: string,
  identity: ServingCapabilityIdentity = {}
): string {
  return JSON.stringify({
    provider: identity.provider ?? "unknown",
    endpoint: resolveEndpointDialect(identity.endpointUrl),
    modelId: modelId || "",
    templateFingerprint: identity.templateFingerprint ?? null,
    instanceFingerprint: identity.instanceFingerprint ?? null
  });
}

/** Stable cache key for provider/model/template boundaries. */
export function requestContextIdentityKey(identity: RequestContextIdentity): string {
  return JSON.stringify({
    provider: identity.provider,
    endpointDialect: identity.endpointDialect,
    modelId: identity.modelId,
    messageDialect: identity.messageDialect,
    toolDialect: identity.toolDialect,
    reasoningDialect: identity.reasoningDialect,
    systemControlPolicy: identity.systemControlPolicy,
    toolSchemaVersion: identity.toolSchemaVersion,
    servedContextLimit: identity.servedContextLimit ?? null
  });
}

/** Remove credentials and query strings while preserving endpoint dialect. */
export function resolveEndpointDialect(baseUrl: string | undefined): string {
  if (!baseUrl) return "unknown";
  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.hostname}${url.port ? `:${url.port}` : ""}${url.pathname}`;
  } catch {
    return baseUrl.split("?")[0] ?? "unknown";
  }
}
