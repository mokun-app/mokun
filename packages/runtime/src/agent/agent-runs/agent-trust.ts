/**
 * User consent for what a repository-shipped agent definition may do on its own.
 *
 * A project agent file (`<project>/.mokun/agents`) or an imported one (Claude
 * folders, plugins) arrives with a clone and can be written by a model, so it
 * must not grant itself permissions, run a script or fire from a schedule or
 * a folder without the user. Same rules as project hooks
 * (`hooks/project-hooks-trust.ts`): consent lives OUTSIDE the workspace in
 * Mokun's config dir (`agent-trust.json`, 0600), is keyed by the canonical
 * project root, is pinned to a digest of the definition (instructions, tools,
 * grants, skills, script, mode, triggers, model, notify, delivery, session), and any
 * change of those needs consent again. Only a user action records it: saving
 * the definition from Mokun's own editor, or `trustAgentDefinition`.
 * App-wide `user` agents are no exception: a model or an import can write the
 * folder too, so they are keyed by one shared "user agents" scope and take the
 * same consent. Agents saved before that rule have no record and ask once.
 */

import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";

import {
  readTrustStoreFile,
  workspaceTrustKey,
  writeTrustStoreFile
} from "../../utils/trust-store-file.js";
import { canonicalizeFsPath } from "../../tools/workspace-write/path-identity.js";
import { canonicalJson } from "../../utils/canonical-json.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { AGENT_PROMPT_MAX_CHARS, parseAgentFields } from "../sub-agent/agent-definition-fields.js";
import type { AgentTrustContent } from "./agent-trust-content.js";
import type { AgentDefinitionInput } from "../sub-agent/agent-definition-writer.js";
import {
  mapDefinitionTools,
  type AgentCatalogEntry,
  type SubAgentDefinitionSource
} from "../sub-agent/agent-definitions.js";

const STORE_FILE = "agent-trust.json";

/**
 * What of a definition the user consents to: everything that steers an
 * unattended run — the instructions, tools, powers, triggers, where the answer
 * goes and which chat it lands in. Title, description and pause are not.
 */
export type AgentTrustSubject = Pick<
  AgentCatalogEntry,
  "name" | "source" | "grants" | "mode" | "script" | "triggers" | "model"
> &
  Partial<
    Pick<
      AgentCatalogEntry,
      "prompt" | "tools" | "notify" | "deliver" | "session" | "skills" | "workflow"
    >
  > & {
    /** Hashes of the skills' and the script file's content; resolved by the caller that knows the project. */
    content?: AgentTrustContent;
  };

export type AgentTrustState = "trusted" | "untrusted" | "changed";

export interface AgentTrustStatus {
  state: AgentTrustState;
  /** Digest of the powers of the current definition; what `trustAgentDefinition` must echo. */
  digest: string;
}

interface AgentTrustEntry {
  digest: string;
  trustedAt: string;
}

interface AgentTrustStore {
  trusted: Record<string, AgentTrustEntry>;
}

/** Whether the definition holds powers that need consent before they take effect. */
export function agentNeedsTrust(entry: AgentTrustSubject): boolean {
  return (
    (entry.grants ?? []).length > 0 ||
    entry.mode === "script" ||
    (entry.triggers ?? []).some((t) => t.kind === "schedule" || t.kind === "folder")
  );
}

const sortedSet = (values: readonly string[]) => [...new Set(values)].sort();

/** `sha256:<hex>` of the normalized definition: list order and key order are not content. */
export function computeAgentTrustDigest(entry: AgentTrustSubject): string {
  const notifyMode =
    entry.notify?.mode ??
    (entry.notify?.done === undefined ? null : entry.notify.done ? "always" : "never");
  const subject = {
    prompt: (entry.prompt ?? "").trim().slice(0, AGENT_PROMPT_MAX_CHARS),
    tools: entry.tools ? sortedSet(entry.tools) : null,
    grants: sortedSet((entry.grants ?? []).map((g) => g.trim())),
    mode: entry.mode ?? "agent",
    script: entry.mode === "script" ? (entry.script ?? "") : "",
    triggers: entry.triggers ?? [],
    model: entry.model ?? null,
    notify: notifyMode,
    deliver: sortedSet(entry.deliver ?? []),
    session: entry.session ?? "new",
    // Only when set, so a definition without skills keeps the digest it was trusted with.
    ...(entry.skills?.length ? { skills: sortedSet(entry.skills) } : {}),
    // Only when set: the Ablauf is a step the run starts with, like a line of the prompt.
    ...(entry.workflow && entry.mode !== "script" ? { workflow: entry.workflow } : {}),
    // Likewise only when there is content to pin, so an agent without skills or script file keeps its digest.
    ...(entry.skills?.length && entry.content?.skills
      ? { skillContent: entry.content.skills }
      : {}),
    ...(entry.mode === "script" && entry.content?.script
      ? { scriptContent: entry.content.script }
      : {})
  };
  return `sha256:${createHash("sha256").update(canonicalJson(subject)).digest("hex")}`;
}

/** A path as the filesystem names it: symlinks resolved, case folded where the volume folds. */
export function canonicalPathKey(workspaceRoot: string): string {
  let real = workspaceRoot;
  try {
    real = realpathSync.native(workspaceRoot);
  } catch (error) {
    noteSuppressedError("agent-trust.realpath", error, "probe");
  }
  return canonicalizeFsPath(real).key;
}

/** App-wide agents are one scope: the same definition is the same agent in every project. */
const USER_AGENTS_SCOPE = "user-agents";

function storeKey(workspaceRoot: string, entry: AgentTrustSubject): string {
  const scope = entry.source === "user" ? USER_AGENTS_SCOPE : canonicalPathKey(workspaceRoot);
  return `${workspaceTrustKey(scope)}\n${entry.source}\n${entry.name.toLowerCase()}`;
}

/**
 * The trust subject the writer will produce from `input`, read through the
 * same field parser the catalog uses. A field the input leaves out reads as
 * absent, so a file that keeps more than the input says digests differently.
 */
export function agentTrustSubjectOfInput(
  source: SubAgentDefinitionSource,
  input: AgentDefinitionInput
): AgentTrustSubject {
  const fields = parseAgentFields(
    {
      model: input.model,
      triggers: input.triggers,
      grants: input.grants,
      skills: input.skills,
      notify: input.notify,
      session: input.session,
      deliver: input.deliver,
      mode: input.mode,
      script: input.script
    },
    () => {}
  );
  const tools = mapDefinitionTools(input.tools);
  return {
    name: input.name,
    source,
    prompt: input.prompt ?? "",
    ...(tools ? { tools } : {}),
    ...fields
  };
}

function readStore(configDir: string): AgentTrustStore {
  const raw = readTrustStoreFile<unknown>(configDir, STORE_FILE, () => undefined);
  const trusted = raw && typeof raw === "object" ? (raw as { trusted?: unknown }).trusted : null;
  const out: AgentTrustStore = { trusted: {} };
  if (!trusted || typeof trusted !== "object") return out;
  for (const [key, value] of Object.entries(trusted)) {
    const entry = value as Partial<AgentTrustEntry> | null;
    if (typeof entry?.digest !== "string") continue;
    out.trusted[key] = {
      digest: entry.digest,
      trustedAt: typeof entry.trustedAt === "string" ? entry.trustedAt : ""
    };
  }
  return out;
}

/**
 * Consent state of `entry` found in `workspaceRoot`'s agent folders; undefined
 * when the definition holds nothing that needs consent. An unreadable store
 * reads as untrusted.
 */
export function resolveAgentTrust(
  configDir: string,
  workspaceRoot: string,
  entry: AgentTrustSubject
): AgentTrustStatus | undefined {
  if (!agentNeedsTrust(entry)) return undefined;
  const digest = computeAgentTrustDigest(entry);
  const known = readStore(configDir).trusted[storeKey(workspaceRoot, entry)];
  if (!known) return { state: "untrusted", digest };
  return { state: known.digest === digest ? "trusted" : "changed", digest };
}

/**
 * Record the user's consent to exactly `entry`. With `expectedDigest` the
 * consent only counts for the definition the user saw: a file that changed
 * since is refused. Only a user action may call this — never the model or a
 * file watcher.
 */
export function recordAgentTrust(
  configDir: string,
  workspaceRoot: string,
  entry: AgentTrustSubject,
  expectedDigest?: string
): AgentTrustStatus | undefined {
  const digest = computeAgentTrustDigest(entry);
  // Checked before "needs no consent": a link's card for a powerless agent still pins what the user read.
  if (expectedDigest !== undefined && expectedDigest !== digest) {
    throw new Error("The automation changed since you reviewed it. Review it again.");
  }
  if (!agentNeedsTrust(entry)) return undefined;
  const store = readStore(configDir);
  store.trusted[storeKey(workspaceRoot, entry)] = { digest, trustedAt: new Date().toISOString() };
  writeTrustStoreFile(configDir, STORE_FILE, store);
  return { state: "trusted", digest };
}
