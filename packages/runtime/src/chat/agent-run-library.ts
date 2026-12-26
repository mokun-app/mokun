/**
 * The delivery of an agent run's final answer into the project library:
 * `library/agent-runs/<agent>/<date-time>.md`. The runtime writes this file
 * itself (the model never does), so it lands inside the library root only —
 * a symlinked `agent-runs` or agent folder that leaves it is refused.
 */

import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { assertRealContainment } from "./chat-files.js";
import { AGENT_RUNS_LIBRARY_DIR, agentRunLibraryRef } from "./agent-run-layout.js";
import { chatProjectLibraryRoot } from "../workspace/chat-session-layout.js";

const pad = (n: number) => String(n).padStart(2, "0");

/** `2026-11-07_08-00-05` in local time: sorts by time and is a legal file name everywhere. */
export function runStamp(at: Date): string {
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}_${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`;
}

export function writeAgentRunToLibrary(input: {
  projectRoot: string;
  agent: string;
  title: string;
  answer: string;
  at: Date;
}): { ref: string; abs: string } {
  const libraryRoot = chatProjectLibraryRoot(input.projectRoot);
  const agentDir = path.join(libraryRoot, AGENT_RUNS_LIBRARY_DIR, input.agent);
  const relative = path.relative(libraryRoot, agentDir);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Agent run folder resolves outside the library");
  }
  // Each folder is checked before the next is created in it: a symlink that
  // leaves the library is refused before anything is made behind it.
  fs.mkdirSync(libraryRoot, { recursive: true });
  let current = libraryRoot;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    assertRealContainment(libraryRoot, current);
    fs.mkdirSync(current, { recursive: true });
  }
  assertRealContainment(libraryRoot, agentDir);
  const base = runStamp(input.at);
  let name = `${base}.md`;
  for (let n = 2; fs.existsSync(path.join(agentDir, name)); n += 1) name = `${base}-${n}.md`;
  const abs = path.join(agentDir, name);
  writeFileAtomic(abs, `# ${input.title}\n\n${input.answer.trim()}\n`);
  return { ref: agentRunLibraryRef(input.agent, name), abs };
}
