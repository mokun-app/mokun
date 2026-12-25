// The model-server questions the agent-run code asks, answered by the runtime's own provider code.
import {
  checkModelReachable,
  getProviderConnectionInfo,
  resolveModelServingSlots,
  type ModelEndpoints
} from "@mokun/runtime";

export const modelEndpoints: ModelEndpoints = {
  connectionInfo: (settings, options) => getProviderConnectionInfo(settings, options),
  servingSlots: (connection) => resolveModelServingSlots(connection),
  reachable: (input) => checkModelReachable(input)
};
