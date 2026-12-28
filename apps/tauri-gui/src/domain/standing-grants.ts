/**
 * What runs without asking because the user once said "always" (runtime
 * `contracts/standing-grants-wire.ts`): read tolerantly from the wire, and how one entry reads in the list.
 */

import { isRecord } from "./is-record.js";
import { abbreviateHomePath } from "./abbreviate-home-path.js";
import { uiText } from "../i18n/ui-text.js";

const KINDS = ["command", "folder", "host", "credential", "connectorTool", "site"] as const;
export type StandingGrantKind = (typeof KINDS)[number];

export interface StandingGrantRef {
  kind: StandingGrantKind;
  value: string;
  shipped?: true;
  generalChats?: true;
}

export interface StandingGrant extends StandingGrantRef {
  label?: string;
  access?: "read" | "write";
  outsideProjects?: true;
  cleanup?: "unusable" | "covered";
  coveredBy?: string;
}

export interface StandingGrants {
  grants: StandingGrant[];
  /** In a project's list: how many of the entries for every project apply here too. */
  everywhere: number;
}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

function readGrant(value: unknown): StandingGrant | null {
  if (!isRecord(value)) return null;
  const kind = KINDS.find((known) => known === value.kind);
  const grantValue = text(value.value);
  if (!kind || !grantValue) return null;
  const label = text(value.label);
  const coveredBy = text(value.coveredBy);
  return {
    kind,
    value: grantValue,
    ...(value.shipped === true ? { shipped: true as const } : {}),
    ...(value.generalChats === true ? { generalChats: true as const } : {}),
    ...(value.outsideProjects === true ? { outsideProjects: true as const } : {}),
    ...(label ? { label } : {}),
    ...(value.access === "read" || value.access === "write" ? { access: value.access } : {}),
    ...(value.cleanup === "unusable" || value.cleanup === "covered"
      ? { cleanup: value.cleanup }
      : {}),
    ...(coveredBy ? { coveredBy } : {})
  };
}

/** A kind this client does not know is left out. */
export function readStandingGrants(value: unknown): StandingGrants {
  const record = isRecord(value) ? value : {};
  const rows = Array.isArray(record.grants) ? record.grants : [];
  return {
    grants: rows.map(readGrant).filter((grant): grant is StandingGrant => grant !== null),
    everywhere: typeof record.everywhere === "number" ? record.everywhere : 0
  };
}

export function standingGrantKey(grant: StandingGrantRef): string {
  return [grant.kind, grant.shipped === true, grant.generalChats === true, grant.value].join("|");
}

/** The grant as `revokeStandingGrants` takes it back. */
export function standingGrantRef(grant: StandingGrant): StandingGrantRef {
  return {
    kind: grant.kind,
    value: grant.value,
    ...(grant.shipped ? { shipped: true as const } : {}),
    ...(grant.generalChats ? { generalChats: true as const } : {})
  };
}

/** Whether adding the prefix again puts the entry back as it was. */
export function isRestorable(grant: StandingGrant): boolean {
  return grant.kind === "command" && !grant.shipped && !grant.generalChats;
}

export function standingGrantTitle(grant: StandingGrant, homeDir: string): string {
  if (grant.label) return grant.label;
  return grant.kind === "folder" ? abbreviateHomePath(grant.value, homeDir) : grant.value;
}

export const STANDING_GRANT_GLYPH: Readonly<Record<StandingGrantKind, string>> = {
  command: "terminal",
  folder: "folder",
  host: "globe",
  credential: "key",
  connectorTool: "plug",
  site: "globe"
};

function reach(grant: StandingGrant): string | null {
  const writes = grant.access === "write";
  switch (grant.kind) {
    case "command":
    case "connectorTool":
      return null;
    case "folder":
      return uiText(
        writes ? "shellSecurity.grants.detail.readWrite" : "shellSecurity.grants.detail.read"
      );
    case "host":
      return uiText("shellSecurity.grants.detail.internet");
    case "credential":
      return uiText("shellSecurity.grants.detail.credential");
    case "site":
      return uiText(
        writes ? "shellSecurity.grants.detail.viewOperate" : "shellSecurity.grants.detail.viewOnly"
      );
  }
}

/** What the title does not say: how far the entry goes, or where it counts. */
export function standingGrantDetail(grant: StandingGrant): string | null {
  const place = grant.generalChats
    ? uiText("shellSecurity.grants.detail.generalChats")
    : grant.outsideProjects
      ? uiText("shellSecurity.grants.detail.outsideProjects")
      : null;
  return [reach(grant), place].filter((part) => part !== null).join(" · ") || null;
}

/** Why cleaning up offers it; null for an entry that does something. */
export function cleanupReason(grant: StandingGrant): string | null {
  if (grant.cleanup === "unusable") return uiText("shellSecurity.grants.cleanup.unusable");
  if (grant.cleanup !== "covered") return null;
  return grant.coveredBy
    ? uiText("shellSecurity.grants.cleanup.coveredBy", { entry: grant.coveredBy })
    : uiText("shellSecurity.grants.cleanup.covered");
}

export type StandingGrantFilter =
  "all" | "commands" | "folders" | "access" | "connectors" | "websites";

const FILTER_KINDS: Readonly<
  Record<Exclude<StandingGrantFilter, "all">, readonly StandingGrantKind[]>
> = {
  commands: ["command"],
  folders: ["folder"],
  access: ["host", "credential"],
  connectors: ["connectorTool"],
  websites: ["site"]
};

const inFilter = (grant: StandingGrant, filter: StandingGrantFilter): boolean =>
  filter === "all" || FILTER_KINDS[filter].includes(grant.kind);

/** "All" and the kinds the list holds; a single kind needs no filter. */
export function standingGrantFilters(grants: readonly StandingGrant[]): StandingGrantFilter[] {
  const present = (Object.keys(FILTER_KINDS) as Exclude<StandingGrantFilter, "all">[]).filter(
    (filter) => grants.some((grant) => inFilter(grant, filter))
  );
  return present.length > 1 ? ["all", ...present] : [];
}

export function shownStandingGrants(
  grants: readonly StandingGrant[],
  filter: StandingGrantFilter,
  query: string,
  homeDir: string
): StandingGrant[] {
  const needle = query.trim().toLowerCase();
  return grants.filter(
    (grant) =>
      inFilter(grant, filter) &&
      (needle === "" ||
        standingGrantTitle(grant, homeDir).toLowerCase().includes(needle) ||
        grant.value.toLowerCase().includes(needle))
  );
}
