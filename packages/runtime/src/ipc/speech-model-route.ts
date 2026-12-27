/**
 * `GET /api/speech/models` (the manifest) and `GET /api/speech/models/<engine>/<file>` (one
 * model file, streamed, with a single byte range so a phone resumes a download). Which files
 * exist is decided by the catalog; the request path only selects among its names.
 */

import { createReadStream } from "node:fs";
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream";
import type { SpeechModelCatalog } from "../speech/speech-model-files.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { byteRange } from "./artifact-export-route.js";
import { answerJson } from "./ipc-crash-boundary.js";
import { errorTextFor } from "./companion-error-text.js";

const MODEL_FILE_PATH_PREFIX = "/api/speech/models/";

/** `<engine>` and the decoded relative file name of a model-file path, or `null` when malformed. */
function parseModelFilePath(pathname: string): { engine: string; relPath: string } | null {
  const segments = pathname.slice(MODEL_FILE_PATH_PREFIX.length).split("/");
  if (segments.length < 2) return null;
  const decoded: string[] = [];
  for (const raw of segments) {
    let segment: string;
    try {
      segment = decodeURIComponent(raw);
    } catch (error) {
      noteSuppressedError("speech-model-route.decode", error, "probe");
      return null;
    }
    if (segment === "" || segment === "." || segment === ".." || /[/\\\0]/.test(segment))
      return null;
    decoded.push(segment);
  }
  const [engine, ...rest] = decoded;
  return { engine: engine as string, relPath: rest.join("/") };
}

export async function serveSpeechModelManifest(
  catalog: SpeechModelCatalog,
  res: ServerResponse
): Promise<void> {
  try {
    res.setHeader("Cache-Control", "no-store");
    answerJson(res, 200, await catalog.manifest());
  } catch (error) {
    answerJson(res, 500, { error: errorTextFor(res, unknownErrorMessage(error)) });
  }
}

export async function serveSpeechModelFile(
  catalog: SpeechModelCatalog,
  pathname: string,
  range: string | undefined,
  res: ServerResponse
): Promise<void> {
  const target = parseModelFilePath(pathname);
  const file = target
    ? await catalog.resolveFile(target.engine, target.relPath).catch((error: unknown) => {
        noteSuppressedError("speech-model-route.resolve", error, "probe");
        return null;
      })
    : null;
  if (!file) return answerJson(res, 404, { error: "Unknown speech model file" });
  const wanted = byteRange(range, file.size);
  const headers = {
    "Content-Type": "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  };
  if (wanted === "unsatisfiable") {
    res.writeHead(416, { ...headers, "Content-Range": `bytes */${file.size}` });
    res.end();
    return;
  }
  const start = wanted?.start ?? 0;
  const end = wanted?.end ?? file.size - 1;
  if (wanted) {
    res.writeHead(206, {
      ...headers,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${file.size}`
    });
  } else {
    res.writeHead(200, { ...headers, "Content-Length": file.size });
  }
  if (file.size === 0) {
    res.end();
    return;
  }
  pipeline(createReadStream(file.absPath, { start, end }), res, (error) => {
    if (error) noteSuppressedError("speech-model-route.stream", error, "best-effort");
  });
}
