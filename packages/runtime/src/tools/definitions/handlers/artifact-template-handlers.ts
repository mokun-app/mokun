import { buildArtifactCraftToolResult } from "../../../design/artifact-craft-policy.js";
import {
  buildMediumEntryResult,
  designProjectMediumResult,
  mediumEntryOpen,
  resolveEntryMedium,
  type DesignMediumEntryDeps
} from "../../../design/design-medium-entry.js";
import { readDesignProjectFact } from "../../artifact/page-medium.js";
import { chatCatalogToolsNotOffered } from "../../chat-tool-surface.js";

export function handleGetArtifactCraft(
  args: Record<string, unknown>,
  workspaceRoot: string,
  mediumEntry?: DesignMediumEntryDeps
): string {
  // A Design tab project (a disk fact) runs on its output type's tool surface.
  const design = readDesignProjectFact(workspaceRoot);
  const requested = args.medium ?? args.family ?? args.id ?? args.name;
  const unofferedTools = design
    ? chatCatalogToolsNotOffered(`design-project:${design.outputType}`)
    : undefined;
  // A Design project already holds its medium's skill: a page medium points there.
  const askedMedium = design ? resolveEntryMedium(args.medium) : null;
  const held = design && askedMedium ? designProjectMediumResult(design, askedMedium) : null;
  if (held) return JSON.stringify(held);
  const medium = !design && mediumEntryOpen(mediumEntry) ? resolveEntryMedium(requested) : null;
  const entry = medium
    ? buildMediumEntryResult({ medium, workspaceRoot, deps: mediumEntry! })
    : null;
  if (entry) return JSON.stringify(entry);
  return JSON.stringify(
    buildArtifactCraftToolResult(
      requested ?? (args.list === true ? "list" : undefined),
      unofferedTools ? { unofferedTools, draftingRuleTold: true } : {}
    )
  );
}
