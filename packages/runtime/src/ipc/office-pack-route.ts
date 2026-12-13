/**
 * IPC for the optional Office rendering pack: status (with the
 * download and disk size the clients show before the user agrees), a
 * background install whose progress the client polls, and removal. Local
 * desktop clients only (method-risk-map).
 */

import {
  installOfficePack,
  officePackStatus,
  removeOfficePack,
  type OfficePackStatus
} from "../tools/document/office-pack.js";
import { findLibreOffice } from "../tools/document/office-render.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface OfficePackRouteStatus extends OfficePackStatus {
  installing: boolean;
  /** A LibreOffice other than the pack that rendering uses (installed by the user or the system). */
  systemSoffice?: string;
  received?: number;
  total?: number;
  error?: string;
}

let job: { received: number; total: number; done: Promise<void> } | null = null;
let lastError: string | undefined;

export function officePackRouteStatus(): OfficePackRouteStatus {
  const pack = officePackStatus();
  const rendering = findLibreOffice();
  return {
    ...pack,
    ...(rendering && rendering !== pack.path ? { systemSoffice: rendering } : {}),
    installing: job !== null,
    ...(job ? { received: job.received, total: job.total } : {}),
    ...(lastError ? { error: lastError } : {})
  };
}

/** Start the install in the background (idempotent while one runs). */
export function startOfficePackInstall(): OfficePackRouteStatus {
  const status = officePackStatus();
  if (!status.supported || status.installed || job) return officePackRouteStatus();
  lastError = undefined;
  const current = { received: 0, total: status.downloadBytes, done: Promise.resolve() };
  current.done = installOfficePack({
    onProgress: (received, total) => {
      current.received = received;
      current.total = total;
    }
  })
    .then(() => undefined)
    .catch((error: unknown) => {
      lastError = unknownErrorMessage(error);
      console.warn(`[office-pack] install failed: ${lastError}`);
    })
    .finally(() => {
      job = null;
    });
  job = current;
  return officePackRouteStatus();
}

export async function removeOfficePackRoute(): Promise<OfficePackRouteStatus> {
  if (job) return { ...officePackRouteStatus(), error: "an install is running" };
  await removeOfficePack();
  lastError = undefined;
  return officePackRouteStatus();
}
