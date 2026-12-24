/**
 * A chat request a provider turns away with HTTP 401/403 is the same fact as a
 * rejected model listing: the key no longer works. The gateway does not know
 * who keeps the credential state, so it reports here and that owner listens.
 * Structural on the status, never on the error text.
 */

import { isAuthRejection } from "../models/provider-catalog-status.js";
import { getProviderDiagnostics } from "./openai-error-mapping.js";
import type { ProviderGateway } from "../models/provider-types.js";

type AuthRejectionListener = (provider: string) => void;

const listeners = new Set<AuthRejectionListener>();

/** Hears every provider wire id whose chat request was turned away. Returns unsubscribe. */
export function onProviderAuthRejected(listener: AuthRejectionListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function report(provider: string, sendsApiKey: boolean, error: unknown): void {
  if (!sendsApiKey || !isAuthRejection(getProviderDiagnostics(error)?.status)) return;
  for (const listener of listeners) listener(provider);
}

/**
 * The gateway with its two request methods reporting a 401/403 before the
 * error travels on unchanged; every other member is the gateway's own. A
 * keyless gateway never reports: its 401 (a request sent before the host
 * handed the keys over, or an endpoint that wants none for chats) is not a
 * rejected key.
 */
export function reportingAuthRejections(
  gateway: ProviderGateway,
  provider: string,
  sendsApiKey: boolean
): ProviderGateway {
  const createChatCompletion: ProviderGateway["createChatCompletion"] = async (...args) => {
    try {
      return await gateway.createChatCompletion(...args);
    } catch (error) {
      report(provider, sendsApiKey, error);
      throw error;
    }
  };
  const streamChatCompletion: ProviderGateway["streamChatCompletion"] = async function* (...args) {
    try {
      yield* gateway.streamChatCompletion(...args);
    } catch (error) {
      report(provider, sendsApiKey, error);
      throw error;
    }
  };
  return new Proxy(gateway, {
    get(target, key) {
      if (key === "createChatCompletion") return createChatCompletion;
      if (key === "streamChatCompletion") return streamChatCompletion;
      if (key === "sendsApiKey") return () => sendsApiKey;
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === "function"
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    }
  });
}
