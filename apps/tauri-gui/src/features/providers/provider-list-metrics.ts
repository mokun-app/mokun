import { SHELL_MODAL_METRICS } from "../../application/derived/shell-modal-metrics.js";
import { controlSizes } from "../../ui/theme/tokens.js";

/** @provenance design */
const ROW_INSET = 12;

/** Geometry of the provider list (Swift `ProviderListMetrics`). */
export const PROVIDER_LIST = {
  /** Up to the detail, whose own `contentInset` is the space between the two columns. */
  width: 264,
  rowHeight: controlSizes.textFieldHeight,
  rowInset: ROW_INSET,
  iconGap: 12,
  iconSize: 18,
  iconColumn: 20,
  /** Puts the marks on the left edge of the page title above the list. */
  leading: SHELL_MODAL_METRICS.contentInset - ROW_INSET,
  /** Above and below the two lines of a row that says what to do. */
  twoLineInset: 8
} as const;
