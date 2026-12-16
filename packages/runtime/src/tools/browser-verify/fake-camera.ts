/**
 * The camera a verify page sees. Chromium's own fake capture device stands in
 * for it, so the page's real `getUserMedia` path runs, and the user's camera
 * can never be reached: permission is only granted to a browser started with
 * the fake device.
 *
 * A picture becomes a short looping clip that holds still, then moves sideways,
 * up and down, and closer, which is what a tracking page needs to be checked.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";

import { ensureProjectStateDir } from "../../project-state/project-state-dir.js";
import { writeFileAtomic } from "../../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { workspaceScanPath } from "../workspace-scan-utils.js";

/** Named cameras; any other value is the workspace path of a picture. */
export const NAMED_CAMERAS = ["test_pattern", "denied"] as const;

export interface FakeCamera {
  /** Launch arguments of the browser that has this camera. */
  launchArgs: readonly string[];
  /** Whether the page's request is allowed; false answers it like a user who says no. */
  granted: boolean;
  /** Tells browsers with different cameras apart in the warm pool. */
  id: string;
  /** What the page was shown, for the result. */
  shows: string;
}

const FAKE_DEVICE = "--use-fake-device-for-media-stream";
/** Headless Chromium has no permission prompt: this answers it, with yes or with no. */
const ANSWER_YES = "--use-fake-ui-for-media-stream";
const ANSWER_NO = `${ANSWER_YES}=deny`;

/** Chromium plays a captured MJPEG file at 30 frames a second, whatever it holds. @provenance external */
const CLIP_FPS = 30;
const CLIP_SECONDS = 8; // @provenance design
const FRAME = { width: 640, height: 480 }; // @provenance design
/** The clip's scene: the picture centered on a plain ground with room to move the frame around it. @provenance design */
const SCENE = { width: 1600, height: 1200, pictureWidth: 1000, pictureHeight: 750 };
/** Frames rendered at once; each is a few milliseconds of native work. @provenance design */
const FRAME_BATCH = 16;
/** Part of the state entry's name, so a changed motion is not answered from an old clip. */
const CLIP_REVISION = 1;

const CLIP_STORY =
  "8 s loop from the moment the page starts the camera: 0-2 s still, 2-4 s sideways, 4-6 s up and down, 6-8 s closer and back";

/** The part of the scene the camera sees at `second`: a hold, then one move at a time, each ending where it began. */
export function cameraWindow(second: number): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const during = (from: number, to: number): number =>
    second <= from || second >= to ? 0 : (second - from) / (to - from);
  const sideways = Math.sin(2 * Math.PI * during(2, 4));
  const upDown = Math.sin(2 * Math.PI * during(4, 6));
  const closer = 0.5 - 0.5 * Math.cos(2 * Math.PI * during(6, 8));
  const width = Math.round(1280 - 300 * closer);
  const height = Math.round((width * FRAME.height) / FRAME.width);
  return {
    left: Math.round((SCENE.width - width) / 2 + 150 * sideways),
    top: Math.round((SCENE.height - height) / 2 + 110 * upDown),
    width,
    height
  };
}

/** The clip as concatenated JPEG frames, the form Chromium's file capture reads. */
async function renderClip(picture: Buffer): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const placed = await sharp(picture)
    .rotate()
    .resize(SCENE.pictureWidth, SCENE.pictureHeight, { fit: "inside" })
    .toBuffer();
  const { data: scene, info } = await sharp({
    create: { width: SCENE.width, height: SCENE.height, channels: 3, background: "#808080" }
  })
    .composite([{ input: placed, gravity: "centre" }])
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const raw = { width: info.width, height: info.height, channels: info.channels };
  const frames: Buffer[] = [];
  const total = CLIP_FPS * CLIP_SECONDS;
  for (let from = 0; from < total; from += FRAME_BATCH) {
    const batch = Array.from({ length: Math.min(FRAME_BATCH, total - from) }, (_, i) => from + i);
    frames.push(
      ...(await Promise.all(
        batch.map((frame) =>
          sharp(scene, { raw })
            .extract(cameraWindow(frame / CLIP_FPS))
            .resize(FRAME.width, FRAME.height)
            .jpeg({ quality: 85 })
            .toBuffer()
        )
      ))
    );
  }
  return Buffer.concat(frames);
}

/** Clips (about 10 MB each) a project keeps; a warm browser may still be reading the latest ones. @provenance cap */
const KEPT_CLIPS = 4;

async function dropOldClips(dir: string): Promise<void> {
  try {
    const clips = await Promise.all(
      (await readdir(dir)).map(async (name) => {
        const file = path.join(dir, name);
        return { file, at: (await stat(file)).mtimeMs };
      })
    );
    clips.sort((a, b) => b.at - a.at);
    await Promise.all(clips.slice(KEPT_CLIPS).map(({ file }) => rm(file, { force: true })));
  } catch (error) {
    noteSuppressedError("fake-camera.dropOldClips", error, "best-effort");
  }
}

/**
 * The camera a `camera` argument names, or why there is none. A picture's clip
 * is rendered once per content and kept in the project's state folder.
 */
export async function prepareFakeCamera(
  workspaceRoot: string,
  value: string
): Promise<{ ok: true; camera: FakeCamera } | { ok: false; error: string }> {
  if (value === "test_pattern") {
    return {
      ok: true,
      camera: { launchArgs: [FAKE_DEVICE, ANSWER_YES], granted: true, id: value, shows: value }
    };
  }
  if (value === "denied") {
    return {
      ok: true,
      camera: { launchArgs: [FAKE_DEVICE, ANSWER_NO], granted: false, id: value, shows: value }
    };
  }
  const file = workspaceScanPath(workspaceRoot, value);
  if (!file || !existsSync(file)) {
    return {
      ok: false,
      error: `camera must be ${NAMED_CAMERAS.join(", ")} or the path of a picture in the workspace (got ${JSON.stringify(value)}).`
    };
  }
  try {
    const picture = await readFile(file);
    const hash = createHash("sha256").update(picture).digest("hex").slice(0, 16);
    const dir = path.join(ensureProjectStateDir(workspaceRoot), "verify-camera");
    const clip = path.join(dir, `${hash}-v${CLIP_REVISION}.mjpeg`);
    if (!existsSync(clip)) {
      await mkdir(dir, { recursive: true });
      writeFileAtomic(clip, await renderClip(picture), { durable: false });
      await dropOldClips(dir);
    }
    return {
      ok: true,
      camera: {
        launchArgs: [FAKE_DEVICE, ANSWER_YES, `--use-file-for-fake-video-capture=${clip}`],
        granted: true,
        id: hash,
        shows: `${value}: ${CLIP_STORY}`
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: `camera: ${JSON.stringify(value)} could not be read as a picture (${unknownErrorMessage(error)}).`
    };
  }
}
