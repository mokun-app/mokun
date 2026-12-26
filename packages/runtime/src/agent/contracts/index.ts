export {
  CONTRACT_MAP_JSON_REL,
  CONTRACT_MAP_MD_REL,
  type ContractBinding,
  type ContractDriftFinding,
  type ContractMapUpdateResult,
  type ContractSignature,
  type ContractShape,
  type ContractSymbol,
  type ProjectContracts
} from "./types.js";

export { detectContractDrift } from "./contract-drift.js";
export { scanProjectContracts } from "./scanner.js";

export {
  contractMapExists,
  ensureContractMap,
  formatContractMapPrompt,
  loadContractMap,
  saveContractMap,
  shouldEnableContractMap,
  workspaceContractCheck
} from "./store.js";
