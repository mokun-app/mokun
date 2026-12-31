/**
 * Sandbox widenings the user allowed for a project: the credential files and
 * hosts a denial named, kept for the project's later chats. The file lives in
 * Mokun's own config folder, never in the workspace: the sandboxed shell can
 * write the workspace, and a grant it could write would open the sandbox on the
 * model's say.
 *
 * Loading re-checks every entry: a credential file must still be a grantable
 * credential file inside the project, a host a plain host name. The spawn
 * checks the files again (`widenedCredentialFiles`).
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { grantableCredentialFile } from "../sandbox/credential-deny.js";
import { isRegistrableHost } from "../utils/public-suffix.js";
import { WIDENING_MAX_ENTRIES } from "./session-shell-rules.js";
import { PACKAGE_DOWNLOADS } from "../sandbox/network-policy.js";
import type { SandboxWidening } from "../sandbox/types.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { canonicalizePath } from "../utils/canonical-path.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const PROJECT_SANDBOX_GRANTS_FILE = "sandbox-grants.json";

const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;

type GrantsFile = { version: 1; projects: Record<string, SandboxWidening> };

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
    : [];
}

function readGrantsFile(configDir: string): GrantsFile {
  const file = path.join(configDir, PROJECT_SANDBOX_GRANTS_FILE);
  if (!existsSync(file)) return { version: 1, projects: {} };
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    const projects = isRecord(parsed) && isRecord(parsed.projects) ? parsed.projects : {};
    const out: Record<string, SandboxWidening> = {};
    for (const [key, entry] of Object.entries(projects)) {
      if (!isRecord(entry)) continue;
      out[key] = { credentialFiles: strings(entry.credentialFiles), hosts: strings(entry.hosts) };
    }
    return { version: 1, projects: out };
  } catch (error) {
    noteSuppressedError("project-sandbox-grants.read", error, "best-effort");
    return { version: 1, projects: {} };
  }
}

function isExistingFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch (error) {
    noteSuppressedError("project-sandbox-grants.isExistingFile", error, "probe");
    return false;
  }
}

/**
 * Only what may still open: a credential file that is still the file the user
 * allowed (its canonical path unchanged, so a link pointed elsewhere since
 * drops it) inside the project, the package downloads, and a public host name
 * (no address, no name of the local network, no shared suffix).
 */
function validFor(projectRoot: string, widening: SandboxWidening): SandboxWidening {
  const files = widening.credentialFiles.filter(
    (file) => grantableCredentialFile(file, [projectRoot]) === file && isExistingFile(file)
  );
  const hosts = widening.hosts
    .map((host) => host.toLowerCase())
    .filter(
      (host) => host === PACKAGE_DOWNLOADS || (HOST_NAME.test(host) && isRegistrableHost(host))
    );
  return {
    credentialFiles: [...new Set(files)].slice(0, WIDENING_MAX_ENTRIES),
    hosts: [...new Set(hosts)].slice(0, WIDENING_MAX_ENTRIES)
  };
}

/** The widening the user allowed for this project, checked again; empty when none. */
export function loadProjectSandboxGrants(configDir: string, projectRoot: string): SandboxWidening {
  const kept = readGrantsFile(configDir).projects[canonicalizePath(projectRoot)];
  return kept ? validFor(projectRoot, kept) : { credentialFiles: [], hosts: [] };
}

/** Keep `widening` for the project (merged with what it already holds). */
export function saveProjectSandboxGrants(
  configDir: string,
  projectRoot: string,
  widening: SandboxWidening
): void {
  const grants = readGrantsFile(configDir);
  const key = canonicalizePath(projectRoot);
  const before = grants.projects[key] ?? { credentialFiles: [], hosts: [] };
  grants.projects[key] = validFor(projectRoot, {
    credentialFiles: [...before.credentialFiles, ...widening.credentialFiles],
    hosts: [...before.hosts, ...widening.hosts]
  });
  try {
    writeGrantsFile(configDir, grants);
  } catch (error) {
    noteSuppressedError("project-sandbox-grants.save", error, "best-effort");
  }
}

function writeGrantsFile(configDir: string, grants: GrantsFile): void {
  writeFileAtomic(
    path.join(configDir, PROJECT_SANDBOX_GRANTS_FILE),
    `${JSON.stringify(grants, null, 2)}\n`
  );
}

/** Take `widening` back from the project. A failed write throws: the user was told it is gone. */
export function removeProjectSandboxGrants(
  configDir: string,
  projectRoot: string,
  widening: SandboxWidening
): void {
  const grants = readGrantsFile(configDir);
  const key = canonicalizePath(projectRoot);
  const before = grants.projects[key];
  if (!before) return;
  grants.projects[key] = {
    credentialFiles: before.credentialFiles.filter(
      (file) => !widening.credentialFiles.includes(file)
    ),
    hosts: before.hosts.filter((host) => !widening.hosts.includes(host.toLowerCase()))
  };
  writeGrantsFile(configDir, grants);
}
