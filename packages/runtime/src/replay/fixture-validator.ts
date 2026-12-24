import path from "node:path";

import { textHasSecret } from "../utils/redaction.js";
import {
  INCIDENT_FIXTURE_VERSION,
  type IncidentFixtureV1,
  type ReplayTraceEventV1
} from "../agent/trace/types.js";

const HIGH_RISK_RE =
  /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\/Users\/[^/\s]+|\/home\/[^/\s]+)/;

function safeFixturePath(candidate: string): boolean {
  if (!candidate || candidate.includes("\0") || path.isAbsolute(candidate)) return false;
  const normalized = path.posix.normalize(candidate.replaceAll("\\", "/"));
  return (
    normalized !== ".." &&
    !normalized.startsWith("../") &&
    !normalized.startsWith(".git/") &&
    !normalized.startsWith("node_modules/") &&
    !/(^|\/)\.env(?:\.|$)/.test(normalized)
  );
}

export function validateIncidentFixture(value: unknown): asserts value is IncidentFixtureV1 {
  if (!value || typeof value !== "object") throw new Error("Incident fixture must be an object");
  const fixture = value as Partial<IncidentFixtureV1>;
  if (fixture.version !== INCIDENT_FIXTURE_VERSION)
    throw new Error("Unsupported incident fixture version");
  if (!fixture.id || !fixture.incidentClass || !fixture.description)
    throw new Error("Fixture identity is incomplete");
  if (fixture.coverage !== "live_tool_args" && fixture.coverage !== "captured_only") {
    throw new Error("Fixture coverage must be explicit");
  }
  if (!Array.isArray(fixture.setupFiles) || !Array.isArray(fixture.events)) {
    throw new Error("Fixture setupFiles and events must be arrays");
  }
  for (const file of fixture.setupFiles) {
    if (!safeFixturePath(file.path)) throw new Error(`Unsafe fixture path: ${file.path}`);
    if (Buffer.byteLength(file.content, "utf8") > 1_000_000)
      throw new Error(`Fixture file too large: ${file.path}`);
    if (file.content.includes("\0"))
      throw new Error(`Binary fixture content forbidden: ${file.path}`);
  }
  const serialized = JSON.stringify(fixture);
  if (HIGH_RISK_RE.test(serialized) || textHasSecret(serialized))
    throw new Error("Fixture contains unresolved credential, PII, or home-path risk");
  for (const event of fixture.events as ReplayTraceEventV1[]) {
    if (event.type !== "tool_call" && event.type !== "tool_result") {
      throw new Error(`Unsupported incident event: ${event.type}`);
    }
    if (event.type === "tool_result") {
      for (const delta of event.workspaceDelta ?? []) {
        if (!safeFixturePath(delta.path))
          throw new Error(`Unsafe workspace delta path: ${delta.path}`);
      }
    }
  }
}

export { safeFixturePath };
