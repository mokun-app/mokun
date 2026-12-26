/**
 * LM Studio's native model listing: unlike the OpenAI-compatible `/models`, it
 * says which models are loaded and with what context. Read once per live
 * listing and recorded as serving descriptors (the identity plane's evidence).
 */

import { providerServerRoot } from "./provider-url-utils.js";
import {
  createProbe,
  lmStudioNativeCatalogs,
  resolveFetch,
  type FetchLike,
  type ProbeHeaders
} from "./serving-metadata-probe.js";
import { type ServingModelDescriptor } from "./serving-model-discovery.js";
import { parseLmStudioServingCatalog } from "./local-serving-model-discovery.js";

/** The descriptors of every model the server lists, or none when it has no native listing. */
export async function fetchLmStudioServingCatalog(
  baseUrl: string,
  options: { headers?: ProbeHeaders; fetchImpl?: FetchLike } = {}
): Promise<ServingModelDescriptor[]> {
  const fetchImpl = resolveFetch(options.fetchImpl);
  if (!fetchImpl) return [];
  const probe = createProbe(fetchImpl, options.headers ? { headers: options.headers } : {});
  const root = providerServerRoot(baseUrl);
  for await (const body of lmStudioNativeCatalogs(probe, root)) {
    const descriptors = parseLmStudioServingCatalog(body);
    if (descriptors.length > 0) return descriptors;
  }
  return [];
}
