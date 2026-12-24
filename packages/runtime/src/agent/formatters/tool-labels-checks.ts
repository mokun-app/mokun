/**
 * Activity labels for the verification scans, the project map and the workplan, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase } from "../presentation/display-catalog/render-phrase.js";

export function checksToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "workspace_web_smoke":
      return phrase("label.running_web_smoke");
    case "workspace_integration_check":
      return phrase("label.checking_integrations");
    case "workspace_asset_integration_check":
      return phrase("label.checking_asset_integrations");
    case "workspace_browser_verify":
      return phrase("label.verifying_in_browser");
    case "workspace_package_security_check":
      return phrase("label.checking_package_security");
    case "workspace_environment_check":
      return phrase("label.checking_environment");
    case "project_map":
      return phrase("label.building_project_map");
    case "workplan":
      switch (typeof parsedArgs?.scope === "string" ? parsedArgs.scope.toLowerCase() : "workplan") {
        case "project_map":
          return phrase("label.updating_project_map");
        default:
          return phrase("label.updating_workplan");
      }
    case "workspace_bootstrap_stack":
      return phrase("label.bootstrapping_stack");
    case "workspace_consistency_check":
      return phrase("label.checking_workspace_consistency");
    case "workspace_contract_check":
      return phrase("label.checking_contracts");
    case "workspace_perf_scan":
      return phrase("label.scanning_performance");
    case "workspace_quality_scan":
      return phrase("label.scanning_code_quality");
    case "workspace_verify_project":
      return phrase("label.verifying_project");
    default:
      return undefined;
  }
}
