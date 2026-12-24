import type { PresentationIcon } from "../../contracts/presentation-types.js";

/**
 * A tool's rail icon is declared in the file that defines the tool and never
 * rides on the `ProviderToolDefinition` object: those objects are serialized
 * whole onto the provider wire, so the declaration lives in a sibling map.
 */
export type ToolIconMap = Readonly<Record<string, PresentationIcon>>;

export function toolIcons(
  byIcon: Partial<Record<PresentationIcon, readonly string[]>>
): ToolIconMap {
  const icons: Record<string, PresentationIcon> = {};
  for (const [icon, names] of Object.entries(byIcon) as Array<[PresentationIcon, string[]]>) {
    for (const name of names) icons[name] = icon;
  }
  return icons;
}
