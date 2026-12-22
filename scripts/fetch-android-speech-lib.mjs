/**
 * Puts the on-device voice library of the Android Companion (sherpa-onnx with ONNX Runtime linked in) at
 * `packages/android-gui/speech/libs/`, verified against `packages/android-gui/speech/sherpa-pin.json`. The
 * 42 MB binary is not committed; Gradle names this script when the file is missing, and CI runs it before
 * the build.
 *
 * CLI: node scripts/fetch-android-speech-lib.mjs [--dir <folder>]
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { downloadVerified } from "./stage-python-runtime.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const speechDir = path.join(here, "..", "packages", "android-gui", "speech");

export async function fetchAndroidSpeechLib({
  dir = path.join(speechDir, "libs"),
  log = console.log
} = {}) {
  const pin = JSON.parse(await readFile(path.join(speechDir, "sherpa-pin.json"), "utf8"));
  await mkdir(dir, { recursive: true });
  const target = path.join(dir, pin.file);
  const fetched = await downloadVerified(pin.url, pin.sha256, target);
  log(`${fetched ? "fetched" : "verified"} sherpa-onnx ${pin.version}: ${target}`);
  return target;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--dir");
  await fetchAndroidSpeechLib(at > 0 ? { dir: path.resolve(process.argv[at + 1]) } : {});
}
