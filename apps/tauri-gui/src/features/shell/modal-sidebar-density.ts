import { controlSizes } from "../../ui/theme/tokens.js";

/**
 * The air in a dialog's navigation column (Swift `ShellModalSidebarDensity`): roomy, or
 * tighter where the roomy list would have to scroll. `inset` is the space above the search
 * field, below it, and under the last row.
 */
export const MODAL_SIDEBAR_DENSITIES = {
  roomy: { inset: 20, groupGap: 24, rowGap: 4 },
  compact: { inset: 16, groupGap: 16, rowGap: 0 }
} as const;

export type ModalSidebarDensity = keyof typeof MODAL_SIDEBAR_DENSITIES;

/** The height a search field and groups of `groupSizes` rows take. */
export function modalSidebarHeight(
  density: ModalSidebarDensity,
  groupSizes: readonly number[]
): number {
  const { inset, groupGap, rowGap } = MODAL_SIDEBAR_DENSITIES[density];
  const rows = groupSizes.reduce(
    (sum, count) => sum + count * controlSizes.row + Math.max(0, count - 1) * rowGap,
    0
  );
  return 3 * inset + controlSizes.row + rows + Math.max(0, groupSizes.length - 1) * groupGap;
}

/** Roomy while the whole list fits `height`; an unknown height (`null`) always fits. */
export function modalSidebarDensity(
  height: number | null,
  groupSizes: readonly number[]
): ModalSidebarDensity {
  return height === null || modalSidebarHeight("roomy", groupSizes) <= height ? "roomy" : "compact";
}
