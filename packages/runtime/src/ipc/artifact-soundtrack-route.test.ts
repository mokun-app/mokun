import { createServer, type Server } from "node:http";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { MotionDeclarations } from "../tools/artifact/artifact-motion-sound.js";

const page = vi.hoisted(() => ({ opened: 0 }));

vi.mock("../tools/browser-verify/render-export.js", () => ({
  withArtifactPage: async (): Promise<MotionDeclarations> => {
    page.opened += 1;
    return {
      duration: 1,
      scenes: [{ id: "intro", at: 0 }],
      sounds: [{ name: "pop", at: 0.2, gain: 1, pan: 0 }],
      score: null
    };
  }
}));

const { artifactExportFormatsFor } = await import("../tools/artifact/artifact-export.js");
const { resetMotionSoundtracks } = await import("../tools/artifact/artifact-motion-sound.js");
const { byteRange, isSoundtrackPath, serveArtifactSoundtrack } =
  await import("./artifact-export-route.js");

const SESSION = "11111111-2222-4333-8444-555555555555";
const FILM = `<script>MokunMotion.sfx("pop", 0.2); MokunMotion.register(tl);</script>`;
/** One second of 48 kHz 16-bit stereo and the 44-byte header. */
const WAV_BYTES = 44 + 48000 * 4;

describe("which pages offer the soundtrack", () => {
  const base = { deckStage: false, deckProject: false, videoFormats: ["mp4"] } as const;

  it("only a motion page that declares sound", () => {
    expect(artifactExportFormatsFor({ ...base, motion: true, sound: true })).toEqual([
      "pdf",
      "png",
      "html",
      "zip",
      "mp4",
      "wav"
    ]);
    expect(artifactExportFormatsFor({ ...base, motion: true })).not.toContain("wav");
    expect(artifactExportFormatsFor({ ...base, sound: true })).not.toContain("wav");
  });
});

describe("byte ranges", () => {
  it("reads a single range and leaves anything else to a full answer", () => {
    expect(byteRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(byteRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(byteRange("bytes=500-5000", 1000)).toEqual({ start: 500, end: 999 });
    expect(byteRange("bytes=0-1,5-9", 1000)).toBeNull();
    expect(byteRange(undefined, 1000)).toBeNull();
    expect(byteRange("bytes=-", 1000)).toBeNull();
    expect(byteRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(byteRange("bytes=9-3", 1000)).toBe("unsatisfiable");
  });

  it("recognises the soundtrack path of a page", () => {
    expect(
      isSoundtrackPath(`/api/artifacts/${SESSION}/artifacts/film/index.html.mokun-sound.wav`)
    ).toBe(true);
    expect(isSoundtrackPath(`/api/artifacts/${SESSION}/artifacts/film/index.html`)).toBe(false);
  });
});

describe("serveArtifactSoundtrack", () => {
  let root: string;
  let server: Server;
  let base: string;

  const write = (rel: string, content: string) => {
    const abs = path.join(root, "chats", SESSION, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  };

  beforeEach(async () => {
    page.opened = 0;
    resetMotionSoundtracks();
    root = realpathSync(makeTempDirSync("artifact-soundtrack-route-"));
    const deps = {
      resolveChatProjectRoots: () => [root],
      getPreviewRoots: () => [],
      store: { getState: () => ({ sessionId: SESSION }) }
    } as unknown as Parameters<typeof serveArtifactSoundtrack>[0];
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      void serveArtifactSoundtrack(deps, url.pathname, req.headers.range, res);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    write("artifacts/film/index.html", FILM);
    write("artifacts/quiet/index.html", "<p>no sound</p>");
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const get = (ref: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/artifacts/${SESSION}/${ref}.mokun-sound.wav`, { headers });

  it("serves the WAV inline, with the ranges an audio element seeks by", async () => {
    const full = await get("artifacts/film/index.html");
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/wav");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    expect(full.headers.get("content-disposition")).toBeNull();
    const body = Buffer.from(await full.arrayBuffer());
    expect(body.length).toBe(WAV_BYTES);
    expect(body.toString("ascii", 0, 4)).toBe("RIFF");

    const part = await get("artifacts/film/index.html", { Range: "bytes=44-47" });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe(`bytes 44-47/${WAV_BYTES}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(body.subarray(44, 48))).toBe(true);

    const beyond = await get("artifacts/film/index.html", { Range: `bytes=${WAV_BYTES}-` });
    expect(beyond.status).toBe(416);
    expect(page.opened).toBe(1);
  });

  it("answers 404 for a page without sound, a missing page and a page of another chat", async () => {
    expect((await get("artifacts/quiet/index.html")).status).toBe(404);
    expect(page.opened).toBe(0);
    expect((await get("artifacts/film/missing.html")).status).toBe(404);
    const other = await fetch(
      `${base}/api/artifacts/99999999-2222-4333-8444-555555555555/artifacts/film/index.html.mokun-sound.wav`
    );
    expect(other.status).toBe(404);
  });
});
