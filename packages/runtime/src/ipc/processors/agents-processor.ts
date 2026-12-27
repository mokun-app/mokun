import { withAgentWireText } from "../../agent/agent-runs/agent-wire-text.js";
import { AgentGrantRefusal } from "../../agent/agent-runs/grant-refusal.js";
import { editAgentGrants } from "../../agent/agent-runs/grant-edit.js";
import { describeAgentGrantsForEditor } from "../../agent/agent-runs/grant-sections.js";
import type { PermissionCatalogServerWire } from "../../agent/agent-runs/permission-catalog.js";
import { previewTrigger } from "../../agent/agent-runs/trigger-summary.js";
import { listAgentTemplates } from "../../agent/agent-runs/agent-templates.js";
import { getProviderConnectionInfo } from "../../provider/provider-factory.js";
import { resolveModelServingSlots, servingLane } from "../../provider/serving-slots.js";
import { hostTimeZone } from "../../agent/agent-runs/host-time-zone.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { IpcRequestError } from "../ipc-request-error.js";
import type { IpcClientAuthTier } from "../method-risk-map.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import {
  IPC_AGENT_METHODS,
  type IpcActionResult,
  type IpcMethod,
  type IpcMethodMap
} from "../protocol.js";

export interface AgentsProcessorContext {
  deps: IpcServerDeps;
  /** The caller's tier; a companion (phone) may not start a script agent. */
  clientAuthTier?: IpcClientAuthTier;
}

async function servingSlots(
  deps: Pick<IpcServerDeps, "getSettings">,
  params: IpcMethodMap["getModelServingSlots"]["params"]
) {
  const settings = deps.getSettings?.();
  // The pick's own provider, not the app default: the endpoint the run would hit.
  const connection = settings
    ? getProviderConnectionInfo({ ...settings, provider: params.provider }, { redact: false })
    : { baseUrl: "", apiKey: "" };
  const serving = await resolveModelServingSlots({
    provider: params.provider,
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey
  });
  return { ...serving, ...servingLane(serving) };
}

/** The connections the editor offers; none when no agent host runs. */
function catalogServers(host: IpcServerDeps["agents"]): PermissionCatalogServerWire[] {
  return host?.listAgentPermissionCatalog()?.servers ?? [];
}

const ruleStrings = (grants: readonly unknown[]): string[] =>
  grants.filter((rule): rule is string => typeof rule === "string");

/** One editor change of the grants; a change that cannot be made answers with its worded refusal. */
function editGrants(host: IpcServerDeps["agents"], params: unknown) {
  const { grants, change } = params as IpcMethodMap["editAgentGrants"]["params"];
  try {
    return {
      success: true,
      grants: editAgentGrants(ruleStrings(grants), change, catalogServers(host))
    };
  } catch (error) {
    return error instanceof AgentGrantRefusal
      ? error.failure()
      : { success: false, error: unknownErrorMessage(error) };
  }
}

export async function handleAgentsAction(
  context: AgentsProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_AGENT_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;
  if (method === "getModelServingSlots") {
    const result = await servingSlots(
      deps,
      params as IpcMethodMap["getModelServingSlots"]["params"]
    );
    return { handled: true, result };
  }
  if (method === "listAgentTemplates") {
    const locale = (params as IpcMethodMap["listAgentTemplates"]["params"])?.locale;
    return { handled: true, result: { success: true, templates: listAgentTemplates(locale) } };
  }
  if (method === "previewAgentTrigger") {
    const { trigger, count, locale } = params as IpcMethodMap["previewAgentTrigger"]["params"];
    const preview = previewTrigger(trigger, {
      ...(count !== undefined ? { count } : {}),
      ...(locale !== undefined ? { locale } : {}),
      ...(hostTimeZone() ? { timeZone: hostTimeZone()! } : {})
    });
    return { handled: true, result: { success: true, ...preview } };
  }
  const host = deps.agents;
  if (method === "describeAgentGrants") {
    const { grants, saved, locale, lastUsed } =
      params as IpcMethodMap["describeAgentGrants"]["params"];
    const described = describeAgentGrantsForEditor(ruleStrings(grants), locale, {
      catalog: catalogServers(host),
      lastUsed,
      ...(saved ? { saved: ruleStrings(saved) } : {})
    });
    return { handled: true, result: { success: true, ...described } };
  }
  if (method === "editAgentGrants") {
    return { handled: true, result: editGrants(host, params) };
  }
  if (!host) {
    if (method === "getAgentsStatus") {
      return {
        handled: true,
        result: {
          waiting: [],
          unreadCount: 0,
          paused: false,
          nextRuns: [],
          agents: [],
          keepAlive: false,
          tray: { waiting: [], agents: [], pausedAll: false }
        }
      };
    }
    return { handled: true, result: { success: false, error: "Automations are not available" } };
  }
  if (method === "runAgent" && context.clientAuthTier === "companion") {
    const { name, projectId } = params as IpcMethodMap["runAgent"]["params"];
    if (host.agentMode({ name, ...(projectId ? { projectId } : {}) }) === "script") {
      throw new IpcRequestError(403, "A script automation can only be started on this Mac");
    }
  }
  try {
    const call = host[method as keyof typeof host] as (p: unknown) => unknown;
    const result = await call.call(host, params);
    // Base English unless the request names a language; the IPC layer words it again for the header's.
    const { locale } = (params ?? {}) as { locale?: unknown };
    return { handled: true, result: withAgentWireText(method, result, locale) };
  } catch (error) {
    if (method === "getAgentsStatus") throw error;
    return { handled: true, result: { success: false, error: unknownErrorMessage(error) } };
  }
}
