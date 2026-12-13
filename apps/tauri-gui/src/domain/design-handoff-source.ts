/**
 * Where a library entry came from when a design was handed off to a chat
 * project: provenance (`handedOffFrom` on `listChatFiles` /
 * `listProjectArtifacts` entries), never a live link. The runtime writes it;
 * clients read it and word the caption "From <Project> / <Design>".
 */

import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface HandedOffFrom {
  designProjectId: string;
  designName: string;
  /** The design folder (UI: project) the design sat in when it was handed off. */
  folderName?: string;
  /** Milliseconds since the epoch. */
  handedOffAt?: number;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** A listing entry's `handedOffFrom`; null when absent or without a design to name. */
export function readHandedOffFrom(value: unknown): HandedOffFrom | null {
  if (!isRecord(value)) return null;
  const designProjectId = text(value.designProjectId);
  const designName = text(value.designName);
  if (!designProjectId || !designName) return null;
  const folderName = text(value.folderName);
  return {
    designProjectId,
    designName,
    ...(folderName ? { folderName } : {}),
    ...(typeof value.handedOffAt === "number" ? { handedOffAt: value.handedOffAt } : {})
  };
}

/** "Brand X / Pitch Deck": the folder, then the design. */
export function handedOffPath(from: HandedOffFrom): string {
  return from.folderName ? `${from.folderName} / ${from.designName}` : from.designName;
}

/** The caption of a library entry that arrived from a design. */
export function handedOffLabel(from: HandedOffFrom): string {
  return uiText("designFolders.library.fromDesign", { path: handedOffPath(from) });
}

/** The same provenance in a spread-ready shape (`...handedOffField(entry.handedOffFrom)`). */
export function handedOffField(value: unknown): { handedOffFrom?: HandedOffFrom } {
  const from = readHandedOffFrom(value);
  return from ? { handedOffFrom: from } : {};
}

/** Equal provenance (a re-read listing keeps the catalog's reference while nothing changed). */
export function sameHandedOff(a: HandedOffFrom | undefined, b: HandedOffFrom | undefined): boolean {
  return (
    a?.designProjectId === b?.designProjectId &&
    a?.designName === b?.designName &&
    a?.folderName === b?.folderName &&
    a?.handedOffAt === b?.handedOffAt
  );
}
