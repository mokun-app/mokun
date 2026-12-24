/**
 * Azure OpenAI / Microsoft Foundry v1 endpoint helpers.
 *
 * Spec (Microsoft GA OpenAI-compatible surface):
 *   base_url = https://{resource}.openai.azure.com/openai/v1
 *            | https://{resource}.services.ai.azure.com/openai/v1
 *   model    = Azure *deployment* name (not the catalog model id)
 *   auth     = api-key header (Bearer also accepted on v1)
 *
 * Users paste either the resource root or an already-suffixed /openai/v1 URL.
 * Data-plane deployment listing with only an API key is retired, so configured
 * deployment names seed the model picker and are merged with GET /models.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";
import { normalizeProviderBaseUrl } from "../models/provider-url-utils.js";
import { trimTrailing } from "../utils/char-trim.js";

const OPENAI_V1_SUFFIX = "/openai/v1";

/** Normalize a user-pasted Azure / Foundry endpoint to the OpenAI v1 base URL. */
export function normalizeAzureOpenAIBaseUrl(raw: string): string {
  const trimmed = trimTrailing(raw.trim(), "/");
  if (!trimmed) return "";

  let url = trimmed;
  try {
    const parsed = new URL(normalizeProviderBaseUrl(trimmed, "azure"));
    url = trimTrailing(`${parsed.protocol}//${parsed.host}${parsed.pathname}`, "/");
  } catch (error) {
    // Keep the trimmed string — factory/gateway will fail loudly on bad URLs.
    noteSuppressedError("azure-openai-config.normalizeAzureOpenAIBaseUrl", error, "probe");
  }

  const lower = url.toLowerCase();
  if (lower.endsWith(OPENAI_V1_SUFFIX)) {
    return url;
  }
  // Tolerate …/openai/v1/chat/completions paste from Azure portal "Target URI".
  const chatIdx = lower.indexOf(`${OPENAI_V1_SUFFIX}/`);
  if (chatIdx >= 0) {
    return url.slice(0, chatIdx + OPENAI_V1_SUFFIX.length);
  }
  // Classic portal Target URI: …/openai/deployments/{name}/chat/completions
  const deploymentsIdx = lower.indexOf("/openai/deployments/");
  if (deploymentsIdx >= 0) {
    return `${url.slice(0, deploymentsIdx)}${OPENAI_V1_SUFFIX}`;
  }
  if (lower.endsWith("/openai")) {
    return `${url}/v1`;
  }
  return `${url}${OPENAI_V1_SUFFIX}`;
}

/**
 * Parse comma / newline / whitespace-separated deployments. An entry may name
 * the model it deploys — `my-coder=gpt-5.4` — because a deployment name is
 * the user's choice and identifies no model record (the same declaration as
 * LiteLLM `base_model` or Continue `model` + `deployment`).
 */
export function parseAzureDeployments(
  raw: string | undefined | null
): Array<{ id: string; model?: string }> {
  if (!raw || typeof raw !== "string") return [];
  const seen = new Set<string>();
  const out: Array<{ id: string; model?: string }> = [];
  for (const part of raw.replace(/\s*=\s*/g, "=").split(/[\s,;]+/)) {
    const [name = "", model = ""] = part.split("=", 2).map((value) => value.trim());
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(model && model !== name ? { id: name, model } : { id: name });
  }
  return out;
}

/** Deployment names (the request `model`) in declaration order. */
export function parseAzureDeploymentIds(raw: string | undefined | null): string[] {
  return parseAzureDeployments(raw).map((deployment) => deployment.id);
}

/** Deployment → model declarations, for the model identity owner. */
export function parseAzureDeploymentRefs(raw: string | undefined | null): Record<string, string> {
  return Object.fromEntries(
    parseAzureDeployments(raw).flatMap((deployment) =>
      deployment.model ? [[deployment.id, deployment.model]] : []
    )
  );
}

/** Detect Azure DeploymentNotFound-style rejection bodies. */
export function isAzureDeploymentNotFound(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes("deploymentnotfound") || lower.includes("deployment not found")) {
    return true;
  }
  if (lower.includes("not deployed")) {
    return true;
  }
  return (
    lower.includes("deployment") &&
    (lower.includes("does not exist") || lower.includes("was not found"))
  );
}
