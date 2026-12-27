import { catalogFailureCopy } from "../../provider/provider-catalog-failure.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { isRecord, asScalarString } from "../../utils/unknown-record.js";
import { discoverLocalServers } from "../../provider/local-server-discovery.js";
import { IPC_PROVIDER_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

/** A listing that failed, as a kind and a sentence in the caller's language. */
function failedListing(error: unknown) {
  const copy = catalogFailureCopy(error, "");
  return { error: copy.text, errorKind: copy.kind, displayPhrases: { error: copy.phrase } };
}

export interface ProviderProcessorContext {
  deps: IpcServerDeps;
}

function requestedProvider(params: unknown): string {
  return params && typeof params === "object" && !Array.isArray(params)
    ? asScalarString((params as { provider?: unknown }).provider).trim()
    : "";
}

async function chatgptPlanAction(
  deps: Pick<IpcServerDeps, "chatgptPlan">,
  method: string,
  params: unknown
): Promise<unknown> {
  const plan = deps.chatgptPlan;
  if (!plan) throw new Error("ChatGPT sign-in is not available in this host");
  switch (method) {
    case "startChatgptPlanSignIn":
      return plan.startSignIn(
        isRecord(params) && params.openBrowser === false ? { openBrowser: false } : {}
      );
    case "cancelChatgptPlanSignIn":
      return plan.cancelSignIn();
    case "signOutChatgptPlan":
      return plan.signOut();
    default:
      return plan.status();
  }
}

function secretStoreAction(
  deps: Pick<IpcServerDeps, "secretStore">
): NonNullable<IpcServerDeps["secretStore"]> {
  if (!deps.secretStore) throw new Error("The secret store is not available in this host");
  return deps.secretStore;
}

/**
 * `getModels` and `testConnection` are explicit refreshes through the catalog
 * owner (`discoverProviderModels`): an empty id is the settings provider, and
 * a provider that is unreachable with nothing cached is an error.
 */
export async function handleProviderAction(
  context: ProviderProcessorContext,
  method: string,
  params: unknown = undefined
): Promise<IpcActionResult> {
  if (!IPC_PROVIDER_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "listProviders":
      return {
        handled: true,
        result: deps.listProviders ? deps.listProviders() : { providers: [] }
      };

    case "revalidateProviderCatalogs":
      deps.revalidateProviderCatalogs?.();
      return { handled: true, result: { ok: true } };

    case "discoverLocalServers":
      return {
        handled: true,
        result: { servers: await discoverLocalServers({ settings: deps.getSettings?.() }) }
      };

    case "getChatgptPlanStatus":
    case "startChatgptPlanSignIn":
    case "cancelChatgptPlanSignIn":
    case "signOutChatgptPlan":
      return { handled: true, result: await chatgptPlanAction(deps, method, params) };

    case "getSecretStoreStatus":
      return { handled: true, result: secretStoreAction(deps).status() };

    case "setLocalKeySecretConsent": {
      if (!isRecord(params) || typeof params.localKey !== "boolean") {
        throw new Error("setLocalKeySecretConsent requires localKey: boolean");
      }
      const secretStore = secretStoreAction(deps);
      secretStore.setLocalKeyConsent(params.localKey);
      return { handled: true, result: secretStore.status() };
    }

    case "testConnection": {
      if (!deps.discoverProviderModels) {
        return { handled: true, result: { success: false, error: "Not available" } };
      }
      try {
        const models = await deps.discoverProviderModels(requestedProvider(params));
        return {
          handled: true,
          result: { success: true, models: models.map((model) => model.id) }
        };
      } catch (err) {
        return { handled: true, result: { success: false, ...failedListing(err) } };
      }
    }

    case "getModels": {
      if (!deps.discoverProviderModels) {
        return { handled: true, result: { models: [], error: "Not available" } };
      }
      try {
        const models = await deps.discoverProviderModels(requestedProvider(params));
        return { handled: true, result: { models: models.map((model) => model.id) } };
      } catch (err) {
        // Never another provider's list: the caller stores what it gets under this one.
        return { handled: true, result: { models: [], ...failedListing(err) } };
      }
    }
  }

  return { handled: false };
}
