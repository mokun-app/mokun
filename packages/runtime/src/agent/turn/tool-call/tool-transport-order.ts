import type { ServingCapabilityIdentity } from "../../../models/request-context-identity.js";
import { toolGrammarRung } from "../../../provider/tool-grammar-evidence.js";
import { isLocalServingProviderUrl } from "../../../models/provider-url-utils.js";

/** A local serving stack: the endpoints Mokun sends closed, `strict` tool schemas to. */
export function sendsStrictTools(identity: ServingCapabilityIdentity | undefined): boolean {
  const endpoint = identity?.endpointUrl;
  return Boolean(endpoint && isLocalServingProviderUrl(endpoint, identity?.provider));
}

/** The serving identity and the dialect latches of the loop asking; both loops hold them. */
export interface TransportOrderHost {
  readonly toolSurface: { readonly servingIdentity: ServingCapabilityIdentity | undefined };
  readonly dialect: {
    readonly dialectModelId: string | undefined;
    readonly inbandDialectActive: unknown;
    readonly structuredToolFallbackActive: boolean;
  };
}

/**
 * Whether tool calls arrive through a grammar compiled from the tool schema:
 * the native channel (no in-band text transport, no structured envelope) of a
 * local serving stack, unless it has since written keys out of declared order.
 * Such a grammar may write keys in declared order; only there can a missing key
 * be the grammar's doing. Hosted APIs get no grammar from Mokun: a key missing
 * there is the model's, and the handler's own error answers it.
 */
export function toolTransportEnforcesDeclaredOrder(host: TransportOrderHost): boolean {
  if (host.dialect.inbandDialectActive || host.dialect.structuredToolFallbackActive) return false;
  if (!sendsStrictTools(host.toolSurface.servingIdentity)) return false;
  const model = host.dialect.dialectModelId;
  return !model || toolGrammarRung(model, host.toolSurface.servingIdentity) !== "free";
}
