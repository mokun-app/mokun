import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { afterAll, afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { listChatArtifactPreviews } from "../../chat/chat-artifact-previews.js";
import { artifactExportFormatsFor, exportHtmlArtifact } from "./artifact-export.js";
import {
  captureArtifactFrames,
  frameAdvanceScript,
  frameTimeMs,
  MAX_VIDEO_DURATION_S,
  MAX_VIDEO_FRAMES,
  parseDeclaredDuration,
  resolveVideoDuration
} from "./artifact-video-capture.js";
import { encodeMp4, gifFrameDelaysMs, findFfmpeg } from "./artifact-video-encode.js";
import { muxWebm } from "./artifact-video-webm.js";
import {
  availableVideoExportFormats,
  pageHasMotion,
  parseVideoExportQuery,
  resetVideoExportFormats,
  resolveVideoFps,
  resolveVideoViewport,
  serialized,
  sourceHasMotion
} from "./artifact-video.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import { resetPlatformCapabilities } from "../document/platform-services.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false; // playwright not installed in this checkout
  }
}

const HELPER = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../platform-helper/.build/release/mokun-platform"
);
const helperBuilt = process.platform === "darwin" && existsSync(HELPER);

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

// ── Container probes (enough of each format to read size, length, frames) ──

function gifInfo(bytes: Buffer): { width: number; height: number; frames: number; ms: number } {
  expect(bytes.subarray(0, 6).toString("latin1")).toBe("GIF89a");
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  let frames = 0;
  let ms = 0;
  for (let i = 0; i < bytes.length - 5; i += 1) {
    // Graphic Control Extension: 21 F9 04 <packed> <delay lo> <delay hi> <transparent> 00
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04) {
      frames += 1;
      ms += bytes.readUInt16LE(i + 4) * 10;
    }
  }
  return { width, height, frames, ms };
}

function mp4Info(bytes: Buffer): { width: number; height: number; seconds: number } {
  let seconds = 0;
  let width = 0;
  let height = 0;
  const walk = (start: number, end: number): void => {
    for (let at = start; at + 8 <= end;) {
      const short = bytes.readUInt32BE(at);
      const size =
        short === 1 ? Number(bytes.readBigUInt64BE(at + 8)) : short === 0 ? end - at : short;
      const type = bytes.subarray(at + 4, at + 8).toString("latin1");
      if (size < 8) return;
      if (["moov", "trak"].includes(type)) walk(at + 8, at + size);
      if (type === "mvhd") {
        const version = bytes[at + 8];
        const scale = bytes.readUInt32BE(at + (version === 1 ? 28 : 20));
        const duration =
          version === 1 ? Number(bytes.readBigUInt64BE(at + 32)) : bytes.readUInt32BE(at + 24);
        seconds = duration / scale;
      }
      if (type === "tkhd") {
        const fixed = at + size - 8;
        width = bytes.readUInt32BE(fixed) / 65536;
        height = bytes.readUInt32BE(fixed + 4) / 65536;
      }
      at += size;
    }
  };
  walk(0, bytes.length);
  return { width, height, seconds };
}

function readVint(
  bytes: Uint8Array,
  at: number,
  keepMarker: boolean
): { value: number; length: number } {
  const first = bytes[at]!;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i += 1) value = value * 256 + bytes[at + i]!;
  return { value, length };
}

function webmInfo(bytes: Uint8Array): {
  width: number;
  height: number;
  durationMs: number;
  blocks: number;
  codec: string;
} {
  const out = { width: 0, height: 0, durationMs: 0, blocks: 0, codec: "" };
  const masters = new Set([0x18538067, 0x1654ae6b, 0xae, 0xe0, 0x1549a966, 0x1f43b675]);
  const walk = (start: number, end: number): void => {
    for (let at = start; at < end;) {
      const id = readVint(bytes, at, true);
      const size = readVint(bytes, at + id.length, false);
      const body = at + id.length + size.length;
      const view = new DataView(bytes.buffer, bytes.byteOffset + body, size.value);
      const uint = (): number => {
        let value = 0;
        for (let i = 0; i < size.value; i += 1) value = value * 256 + bytes[body + i]!;
        return value;
      };
      if (masters.has(id.value)) walk(body, body + size.value);
      else if (id.value === 0xb0) out.width = uint();
      else if (id.value === 0xba) out.height = uint();
      else if (id.value === 0x4489) out.durationMs = view.getFloat64(0);
      else if (id.value === 0xa3) out.blocks += 1;
      else if (id.value === 0x86)
        out.codec = new TextDecoder().decode(bytes.subarray(body, body + size.value));
      at = body + size.value;
    }
  };
  expect(readVint(bytes, 0, true).value).toBe(0x1a45dfa3);
  walk(0, bytes.length);
  return out;
}

// ── Pure decisions ──────────────────────────────────────────────────────────

describe("video export decisions", () => {
  it("reads data-duration in seconds or milliseconds", () => {
    expect(parseDeclaredDuration("6")).toBe(6);
    expect(parseDeclaredDuration("1.5s")).toBe(1.5);
    expect(parseDeclaredDuration("2500ms")).toBe(2.5);
    expect(parseDeclaredDuration("soon")).toBeNull();
    expect(parseDeclaredDuration("0")).toBeNull();
    expect(parseDeclaredDuration(null)).toBeNull();
  });

  it("takes the request, then data-duration, then the longest finite animation, else the default", () => {
    const page = { declared: 4, finiteMs: 2000, endless: false };
    expect(resolveVideoDuration({ ...page, requested: 3 })).toEqual({
      seconds: 3,
      source: "request"
    });
    expect(resolveVideoDuration({ ...page, requested: 600 }).seconds).toBe(MAX_VIDEO_DURATION_S);
    expect(resolveVideoDuration(page)).toEqual({ seconds: 4, source: "declared" });
    expect(resolveVideoDuration({ ...page, declared: null })).toEqual({
      seconds: 2,
      source: "animations"
    });
    // A short intro beside an endless loop: the loop needs the default length.
    expect(resolveVideoDuration({ declared: null, finiteMs: 800, endless: true })).toEqual({
      seconds: 6,
      source: "default"
    });
    expect(resolveVideoDuration({ declared: null, finiteMs: 9000, endless: true }).seconds).toBe(9);
    expect(resolveVideoDuration({ declared: null, finiteMs: 0, endless: false }).source).toBe(
      "default"
    );
  });

  it("takes a registered motion timeline's length before data-duration, under the request", () => {
    const page = { declared: 4, motion: 12.5, finiteMs: 2000, endless: true };
    expect(resolveVideoDuration(page)).toEqual({ seconds: 12.5, source: "declared" });
    expect(resolveVideoDuration({ ...page, requested: 3 })).toEqual({
      seconds: 3,
      source: "request"
    });
    expect(resolveVideoDuration({ ...page, motion: null }).seconds).toBe(4);
    expect(resolveVideoDuration({ ...page, motion: 400 }).seconds).toBe(MAX_VIDEO_DURATION_S);
  });

  it("bounds a clip by its frame count at the chosen frame rate", () => {
    const film = { declared: null, motion: 110, finiteMs: 0, endless: false };
    expect(resolveVideoDuration({ ...film, fps: 30 }).seconds).toBe(110);
    expect(resolveVideoDuration({ ...film, fps: 60 }).seconds).toBe(MAX_VIDEO_FRAMES / 60);
    expect(resolveVideoDuration({ ...film, fps: 15, requested: 500 }).seconds).toBe(
      MAX_VIDEO_DURATION_S
    );
    expect(Math.round(resolveVideoDuration({ ...film, fps: 60 }).seconds * 60)).toBe(
      MAX_VIDEO_FRAMES
    );
  });

  it("seeks the motion timeline to the frame's time before advancing the clock", () => {
    const script = frameAdvanceScript(1033, 34);
    expect(script.indexOf("motion.seek(1.033)")).toBeGreaterThan(0);
    expect(script.indexOf("motion.seek(1.033)")).toBeLessThan(script.indexOf("advance(34)"));
    // The script runs against pages with and without the kit.
    const calls: string[] = [];
    const run = (motion: unknown): void => {
      vm.runInNewContext(script, {
        window: {
          __mokunMotion: motion,
          __mokunVideo: { advance: (dt: number) => calls.push(`advance ${dt}`) }
        }
      });
    };
    run({ seek: (t: number) => calls.push(`seek ${t}`) });
    run(undefined);
    expect(calls).toEqual(["seek 1.033", "advance 34", "advance 34"]);
  });

  it("steps frames in whole milliseconds and GIF delays without drift", () => {
    expect([0, 1, 2, 3].map((i) => frameTimeMs(i, 30))).toEqual([0, 33, 67, 100]);
    const delays = gifFrameDelaysMs(15, 15);
    expect(delays.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(new Set(delays)).toEqual(new Set([60, 70]));
  });

  it("finds motion from code structure only", () => {
    expect(sourceHasMotion("<style>.a{animation: spin 1s linear infinite}</style>")).toBe(true);
    expect(sourceHasMotion("<style>.a{animation-iteration-count:infinite}</style>")).toBe(true);
    expect(sourceHasMotion("<script>requestAnimationFrame(tick)</script>")).toBe(true);
    expect(sourceHasMotion("<script>renderer.setAnimationLoop(draw)</script>")).toBe(true);
    expect(sourceHasMotion('<html data-duration="8">')).toBe(true);
    expect(sourceHasMotion("<video autoplay muted src=a.mp4>")).toBe(true);
    // A one-shot entrance fade or a page that merely talks about animation is not motion.
    expect(sourceHasMotion("<style>.a{animation: fade .4s ease-out}</style>")).toBe(false);
    expect(sourceHasMotion("<p>Infinite animation ideas</p>")).toBe(false);
  });

  it("parses the export query and resolves fps and the device viewport", () => {
    expect(parseVideoExportQuery({ duration: "4", fps: "24", device: "phone" })).toEqual({
      duration: 4,
      fps: 24,
      device: "phone"
    });
    expect(parseVideoExportQuery({ duration: "x", fps: "-2", device: "watch" })).toEqual({});
    expect(resolveVideoFps("gif")).toBe(15);
    expect(resolveVideoFps("mp4")).toBe(30);
    expect(resolveVideoFps("webm", 240)).toBe(60);
    expect(resolveVideoViewport()).toEqual({ width: 1280, height: 800 });
    expect(resolveVideoViewport("phone")).toEqual({ width: 390, height: 844 });
  });

  it("offers video formats only for motion, and only the producible ones", () => {
    const base = { deckStage: false, deckProject: false };
    expect(artifactExportFormatsFor({ ...base, videoFormats: ["gif", "webm"] })).toEqual([
      "pdf",
      "png",
      "html",
      "zip"
    ]);
    expect(
      artifactExportFormatsFor({ ...base, motion: true, videoFormats: ["gif", "webm"] })
    ).toEqual(["pdf", "png", "html", "zip", "gif", "webm"]);
    expect(
      artifactExportFormatsFor({
        deckStage: true,
        deckProject: false,
        motion: true,
        videoFormats: []
      })
    ).toEqual(["pdf", "png", "html", "zip", "pptx", "pptx_image"]);
  });
});

describe("muxWebm", () => {
  it("writes a seekable one-track WebM with size, codec and duration", () => {
    const chunks = Array.from({ length: 6 }, (_, i) => ({
      timestampUs: Math.round((i * 1e6) / 30),
      key: i % 3 === 0,
      data: new Uint8Array([i, i, i])
    }));
    const file = muxWebm(
      { codec: "vp9", width: 320, height: 200, fps: 30, durationMs: 200 },
      chunks
    );
    expect(webmInfo(file)).toEqual({
      width: 320,
      height: 200,
      durationMs: 200,
      blocks: 6,
      codec: "V_VP9"
    });
  });

  it("refuses a stream that does not start with a key frame", () => {
    expect(() =>
      muxWebm({ codec: "vp8", width: 2, height: 2, fps: 1, durationMs: 1000 }, [
        { timestampUs: 0, key: false, data: new Uint8Array([1]) }
      ])
    ).toThrow(/key frame/);
  });
});

// ── Listing ─────────────────────────────────────────────────────────────────

function designProject(outputType: string): { root: string; chat: string } {
  const root = makeTempDirSync("mokun-video-list-");
  const chat = "35d76c35-ca04-4e06-b60e-e89c676d9476";
  writeFileSync(
    path.join(root, ".mokun-chat-project.json"),
    JSON.stringify({ id: "p", design: { outputType } })
  );
  mkdirSync(path.join(root, "chats", chat, "artifacts"), { recursive: true });
  return { root, chat };
}

function page(root: string, chat: string, unit: string, html: string): void {
  const dir = path.join(root, "chats", chat, "artifacts", unit);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "index.html"), html);
}

describe("listChatArtifactPreviews video formats", () => {
  afterEach(() => resetVideoExportFormats());

  it("offers this machine's video formats on motion pages and animation projects only", () => {
    const here = availableVideoExportFormats();
    const site = designProject("website");
    page(site.root, site.chat, "loop", "<style>.a{animation:s 2s infinite}</style><div class=a>");
    page(site.root, site.chat, "still", "<h1>Hello</h1>");
    writeFileSync(
      path.join(site.root, "chats", site.chat, "artifacts", "loop", "x.js"),
      "requestAnimationFrame(f)"
    );
    const units = listChatArtifactPreviews(site.root, site.chat).units;
    const exportsOf = (name: string): string[] =>
      units.find((unit) => unit.unit.endsWith(name))?.exports ?? [];
    expect(exportsOf("loop")).toEqual(expect.arrayContaining(here));
    expect(exportsOf("still").some((format) => ["mp4", "gif", "webm"].includes(format))).toBe(
      false
    );

    const film = designProject("animation");
    page(film.root, film.chat, "clip", "<h1>Title card</h1>");
    const clip = listChatArtifactPreviews(film.root, film.chat).units[0];
    expect(clip?.exports).toEqual(expect.arrayContaining(here));
  });
});

// ── Filming and encoding (Chromium) ─────────────────────────────────────────

const MOTION_PAGE = `<!doctype html><html data-duration="1"><head><style>
html,body{margin:0;background:#fff}
@keyframes slide{from{transform:translateX(0)}to{transform:translateX(220px)}}
.box{width:40px;height:40px;background:#e11d48;animation:slide 1s linear infinite}
</style></head><body><div class="box"></div><canvas id="c" width="300" height="40"></canvas>
<script>
const ctx = document.getElementById("c").getContext("2d");
let late = 0;
setTimeout(() => { late = 1; }, 450);
setInterval(() => { late += 1; }, 200);
function tick(ts) {
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 300, 40);
  ctx.fillStyle = "#2563eb"; ctx.fillRect((ts / 5) % 300, Math.random() * 30, 10, 10);
  ctx.fillStyle = "#000"; ctx.fillText(Date.now() + " " + performance.now() + " " + late, 120, 30);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
</script></body></html>`;

async function film(dir: string, html = MOTION_PAGE) {
  const capture = await captureArtifactFrames(html, {
    width: 320,
    height: 200,
    fps: 10,
    outDir: dir
  });
  if (!capture) throw new Error("Chromium unavailable");
  return capture;
}

const sha = (file: string): string => createHash("sha256").update(readFileSync(file)).digest("hex");

describe.skipIf(!chromiumAvailable())("video export (Chromium)", () => {
  it("films the same frames every run, and the frames move", async () => {
    const first = await film(makeTempDirSync("mokun-video-a-"));
    const second = await film(makeTempDirSync("mokun-video-b-"));
    expect(first.source).toBe("declared");
    expect(first.frames).toHaveLength(10);
    expect(first.frames.map(sha)).toEqual(second.frames.map(sha));
    expect(new Set(first.frames.map(sha)).size).toBeGreaterThan(5);
  }, 120_000);

  it("shows each frame's own time on canvas and WebGL (no frame captured late)", async () => {
    const draws = {
      c2d: "const c=el.getContext('2d');function f(t){c.fillStyle='rgb('+Math.round(t/100)*4+',0,0)';c.fillRect(0,0,100,100);requestAnimationFrame(f)}",
      webgl:
        "const g=el.getContext('webgl');function f(t){g.clearColor(Math.round(t/100)*4/255,0,0,1);g.clear(g.COLOR_BUFFER_BIT);requestAnimationFrame(f)}"
    };
    const { default: sharp } = await import("sharp");
    for (const draw of Object.values(draws)) {
      const html = `<style>body{margin:0}</style><canvas width=100 height=100></canvas><script>const el=document.querySelector('canvas');${draw};requestAnimationFrame(f)</script>`;
      const capture = await captureArtifactFrames(html, {
        width: 200,
        height: 200,
        fps: 10,
        duration: 1,
        outDir: makeTempDirSync("mokun-video-time-")
      });
      const shown: number[] = [];
      for (const file of capture?.frames ?? []) {
        const { data } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
        shown.push(Math.round((data[(50 * 200 + 50) * 3] ?? 0) / 4));
      }
      expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  }, 60_000);

  it("takes the length from the page's animations when it declares none", async () => {
    const capture = await film(
      makeTempDirSync("mokun-video-len-"),
      "<style>@keyframes f{to{opacity:0}}div{animation:f 700ms 300ms}</style><div>x</div>"
    );
    expect(capture.source).toBe("animations");
    expect(capture.frames).toHaveLength(10);
  }, 60_000);

  it("exports a GIF of the page's size and length", async () => {
    const dir = makeTempDirSync("mokun-video-gif-");
    writeFileSync(path.join(dir, "page.html"), MOTION_PAGE);
    const result = await exportHtmlArtifact(path.join(dir, "page.html"), "gif", dir, {
      duration: 2
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.mimeType).toBe("image/gif");
    expect(result.filename).toBe("page.gif");
    expect(gifInfo(result.body)).toEqual({ width: 1280, height: 800, frames: 30, ms: 2000 });
  }, 120_000);

  it("exports a WebM at the device view's size and the requested length", async () => {
    const dir = makeTempDirSync("mokun-video-webm-");
    writeFileSync(path.join(dir, "page.html"), MOTION_PAGE);
    const result = await exportHtmlArtifact(path.join(dir, "page.html"), "webm", dir, {
      duration: 1.5,
      device: "phone"
    });
    if (!result.ok) throw new Error(result.message);
    const info = webmInfo(new Uint8Array(result.body));
    expect(info).toMatchObject({ width: 390, height: 844, durationMs: 1500, blocks: 45 });
    expect(["V_VP9", "V_VP8"]).toContain(info.codec);
  }, 120_000);

  it("stops filming when the export is cancelled", async () => {
    const dir = makeTempDirSync("mokun-video-cancel-");
    writeFileSync(path.join(dir, "page.html"), MOTION_PAGE);
    const abort = new AbortController();
    abort.abort();
    const result = await exportHtmlArtifact(path.join(dir, "page.html"), "gif", dir, {
      signal: abort.signal
    });
    expect(result).toMatchObject({ ok: false, status: 499 });
  });

  it.skipIf(!helperBuilt)(
    "encodes H.264 MP4 with the platform helper",
    async () => {
      const previous = process.env.MOKUN_PLATFORM_HELPER;
      process.env.MOKUN_PLATFORM_HELPER = HELPER;
      resetPlatformCapabilities();
      try {
        const dir = makeTempDirSync("mokun-video-mp4-");
        const capture = await film(dir);
        const { body, engine } = await encodeMp4(capture, path.join(dir, "clip.mp4"), {
          engines: ["helper"]
        });
        expect(engine).toBe("helper");
        expect(mp4Info(body)).toEqual({ width: 320, height: 200, seconds: 1 });
      } finally {
        if (previous === undefined) delete process.env.MOKUN_PLATFORM_HELPER;
        else process.env.MOKUN_PLATFORM_HELPER = previous;
        resetPlatformCapabilities();
      }
    },
    120_000
  );

  it.skipIf(!findFfmpeg())(
    "encodes H.264 MP4 with ffmpeg",
    async () => {
      const dir = makeTempDirSync("mokun-video-ffmpeg-");
      const capture = await film(dir);
      const { body, engine } = await encodeMp4(capture, path.join(dir, "clip.mp4"), {
        engines: ["ffmpeg"]
      });
      expect(engine).toBe("ffmpeg");
      const info = mp4Info(body);
      expect(info).toMatchObject({ width: 320, height: 200 });
      expect(info.seconds).toBeCloseTo(1, 1);
    },
    120_000
  );
});

describe("motion scan of a page's local files", () => {
  it("reads a script in the folder but not one a link points outside of", () => {
    const base = makeTempDirSync("mokun-motion-scan-");
    const dir = path.join(base, "page");
    mkdirSync(dir);
    writeFileSync(path.join(base, "loop.js"), "requestAnimationFrame(tick);");
    writeFileSync(path.join(dir, "own.js"), "requestAnimationFrame(tick);");
    symlinkSync(path.join(base, "loop.js"), path.join(dir, "linked.js"));
    const scan = (name: string): boolean => {
      const abs = path.join(dir, `${name}.html`);
      writeFileSync(abs, `<script src="${name}.js"></script>`);
      return pageHasMotion(abs, statSync(abs));
    };
    writeFileSync(path.join(dir, "own.html"), "");
    expect(scan("own")).toBe(true);
    writeFileSync(path.join(dir, "linked.html"), "");
    expect(scan("linked")).toBe(false);
  });
});

describe("video export queue", () => {
  it("answers a stopped export at once while another one holds the queue", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const first = serialized(
      async () => {
        await gate;
        return "first";
      },
      undefined,
      "cancelled"
    );
    const stop = new AbortController();
    let ran = false;
    const second = serialized(
      async () => {
        ran = true;
        return "second";
      },
      stop.signal,
      "cancelled"
    );
    stop.abort();
    expect(await second).toBe("cancelled");
    expect(ran).toBe(false);
    release();
    expect(await first).toBe("first");
  });
});
