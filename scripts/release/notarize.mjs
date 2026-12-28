#!/usr/bin/env node
/**
 * Submits a file to Apple's notary service and waits for the verdict.
 *
 * Uploading and waiting are separate `notarytool` calls: Apple can take twenty minutes,
 * and `submit --wait` loses the whole build when the network drops or the tool crashes
 * in that time. Here a failed upload is sent again, and a failed question is asked again.
 * Only Apple's own verdict, or the time limit, ends the wait.
 *
 *   node scripts/release/notarize.mjs <file.zip|file.dmg> --profile <name> [--keychain <path>]
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const UPLOAD_ATTEMPTS = 3;
const ASK_EVERY_MS = 30_000;
const TIME_LIMIT_MS = 60 * 60_000;

/** The JSON object `notarytool` printed, or undefined when it crashed or printed none. */
function answerOf({ status, stdout }) {
  if (status !== 0) return undefined;
  try {
    return JSON.parse(stdout);
  } catch {
    return undefined;
  }
}

/** Why a call gave no answer, in one line. */
function reasonOf({ status, signal, stderr }) {
  const line = (stderr ?? "").trim().split("\n")[0];
  return line || (signal ? `ended by ${signal}` : `exit code ${status}`);
}

/**
 * Resolves with the submission id once Apple accepted the file, and throws otherwise.
 * @param {{ file: string, credentials: string[],
 *   tool: (args: string[]) => { status: number | null, signal?: string | null, stdout: string, stderr: string },
 *   wait?: (ms: number) => Promise<unknown>, now?: () => number, log?: (line: string) => void }} options
 */
export async function notarize({
  file,
  credentials,
  tool,
  wait = sleep,
  now = Date.now,
  log = console.log
}) {
  const ask = (...args) => tool([...args, ...credentials, "--output-format", "json"]);

  let id;
  for (let attempt = 1; !id; attempt++) {
    const result = ask("submit", file);
    id = answerOf(result)?.id;
    if (id) break;
    log(`upload ${attempt} of ${UPLOAD_ATTEMPTS} failed: ${reasonOf(result)}`);
    if (attempt === UPLOAD_ATTEMPTS) throw new Error(`could not upload ${path.basename(file)}`);
    await wait(ASK_EVERY_MS);
  }
  log(`submitted ${path.basename(file)} as ${id}`);

  const deadline = now() + TIME_LIMIT_MS;
  while (now() < deadline) {
    const result = ask("info", id);
    const verdict = answerOf(result)?.status;
    if (verdict === "Accepted") {
      log(`accepted ${id}`);
      return id;
    }
    if (verdict && verdict !== "In Progress") {
      log(tool(["log", id, ...credentials]).stdout);
      throw new Error(`notarization of ${path.basename(file)} ended as ${verdict}`);
    }
    if (!verdict) log(`no answer about ${id}, asking again: ${reasonOf(result)}`);
    await wait(ASK_EVERY_MS);
  }
  throw new Error(`no verdict on ${path.basename(file)} (${id}) after an hour`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { profile: { type: "string" }, keychain: { type: "string" } }
  });
  const [file] = positionals;
  if (!file || !values.profile) {
    console.error("usage: notarize.mjs <file> --profile <name> [--keychain <path>]");
    process.exit(2);
  }
  const credentials = ["--keychain-profile", values.profile];
  if (values.keychain) credentials.push("--keychain", values.keychain);
  try {
    await notarize({
      file,
      credentials,
      tool: (args) => spawnSync("xcrun", ["notarytool", ...args], { encoding: "utf8" })
    });
  } catch (error) {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${error.message}` : error.message);
    process.exit(1);
  }
}
