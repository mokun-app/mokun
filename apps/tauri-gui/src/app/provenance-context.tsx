/**
 * The app's one `useProvenance` (`use-provenance.ts`) handed to the Design
 * preview bar and the Canvas, which both show a copied page's chip: neither
 * threads navigation through its hooks, each asks for the chip of its page's
 * lineage. Outside the provider (tests, standalone panes) no page has a chip.
 */

import { createContext, useContext, type JSX, type ReactNode } from "react";
import type { ProvenanceChipProps } from "../features/chat/ProvenanceChip.js";
import type { ProvenanceChipper, ProvenancePage } from "./use-provenance.js";

const NO_CHIP: ProvenanceChipper = () => null;

const ProvenanceContext = createContext<ProvenanceChipper>(NO_CHIP);

export function ProvenanceProvider(props: {
  chip: ProvenanceChipper;
  children: ReactNode;
}): JSX.Element {
  return (
    <ProvenanceContext.Provider value={props.chip}>{props.children}</ProvenanceContext.Provider>
  );
}

/** The chip of a page; null for a page that is no copy and has no changed copy. */
export function useProvenanceChip(page: ProvenancePage): ProvenanceChipProps | null {
  return useContext(ProvenanceContext)(page);
}
