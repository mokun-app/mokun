import type { StandingGrantRef } from "../../contracts/standing-grants-wire.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcMethodMap } from "../protocol/method-map.js";

type GrantDeps = Pick<IpcServerDeps, "standingGrants">;
type PlaceParams = { workspaceRoot?: string; scope?: "global" | "project" };

const KINDS: ReadonlySet<unknown> = new Set([
  "command",
  "folder",
  "host",
  "credential",
  "connectorTool",
  "site"
] satisfies StandingGrantRef["kind"][]);

function portOf(deps: GrantDeps): NonNullable<IpcServerDeps["standingGrants"]> {
  if (!deps.standingGrants) throw new Error("Permissions are not available in this runtime");
  return deps.standingGrants;
}

function isGrantRef(value: unknown): value is StandingGrantRef {
  return isRecord(value) && KINDS.has(value.kind) && typeof value.value === "string";
}

export function listStandingGrants(
  deps: GrantDeps,
  params: unknown
): IpcMethodMap["listStandingGrants"]["result"] {
  const port = portOf(deps);
  return port.list(port.projectOf(params ?? {}));
}

export async function revokeStandingGrants(
  deps: GrantDeps,
  params: unknown
): Promise<IpcMethodMap["revokeStandingGrants"]["result"]> {
  const port = portOf(deps);
  const { grants, ...place } = params as { grants?: unknown } & PlaceParams;
  const named = Array.isArray(grants) ? grants.filter(isGrantRef) : [];
  if (named.length === 0) throw new Error("revokeStandingGrants requires grants");
  const project = port.projectOf(place);
  const general = named.filter((grant) => grant.generalChats);
  if (project === undefined && general.length > 0)
    await port.revoke(port.generalChatsRoot, general);
  const rest = project === undefined ? named.filter((grant) => !grant.generalChats) : named;
  if (rest.length > 0) await port.revoke(project, rest);
  return port.list(project);
}

export function listProjectOverrides(
  deps: GrantDeps
): IpcMethodMap["listProjectOverrides"]["result"] {
  return { projects: portOf(deps).projectOverrides() };
}
