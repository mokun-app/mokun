/**
 * The camera a verify page sees. Chromium's own fake capture device stands in
 * for it, so the page's real `getUserMedia` path runs, and the user's camera
 * can never be reached: permission is only granted to a browser started with
 * the fake device.
 *
 * A picture becomes a short looping clip that holds still, then moves sideways,
 * up and down, and closer, which is what a tracking page needs to be checked.
 */
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeHostStagingDir } from "../../platform/host-staging.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { workspaceScanPath } from "../../workspace/workspace-scan-utils.js";

/** Named cameras; any other value is the workspace path of a picture. */
export const NAMED_CAMERAS = ["test_pattern", "denied"] as const;

export interface FakeCamera {
  /** Launch arguments of the browser that has this camera. */
  launchArgs: readonly string[];
  /** Whether the page's request is allowed; false answers it like a user who says no. */
  granted: boolean;
  /** Where the warm pool keeps browsers with this camera; absent = the run starts and closes its own. */
  poolId?: string;
  /** What the page was shown, for the result. */
  shows: string;
  /** Removes what the camera left on disk; call it when the run is over. */
  dispose?: () => Promise<void>;
}

const FAKE_DEVICE = "--use-fake-device-for-media-stream";
/**
 * A verify browser without a `camera`: it has none at all. Otherwise a page
 * would see whether the user's machine has one and fail differently for it.
 */
export const NO_CAMERA_LAUNCH_ARGS: readonly string[] = [`${FAKE_DEVICE}=device-count=0`];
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

/**
 * The camera a `camera` argument names, or why there is none. A picture's clip
 * lives in a private staging folder for this one run: what the user showed the
 * page is kept nowhere.
 */
export async function prepareFakeCamera(
  workspaceRoot: string,
  value: string
): Promise<{ ok: true; camera: FakeCamera } | { ok: false; error: string }> {
  if (value === "test_pattern") {
    return {
      ok: true,
      camera: { launchArgs: [FAKE_DEVICE, ANSWER_YES], granted: true, poolId: value, shows: value }
    };
  }
  if (value === "denied") {
    return {
      ok: true,
      camera: { launchArgs: [FAKE_DEVICE, ANSWER_NO], granted: false, poolId: value, shows: value }
    };
  }
  const file = workspaceScanPath(workspaceRoot, value);
  if (!file || !existsSync(file)) {
    return {
      ok: false,
      error: `camera must be ${NAMED_CAMERAS.join(", ")} or the path of a picture in the workspace (got ${JSON.stringify(value)}).`
    };
  }
  let scratch: string | undefined;
  const dispose = async (): Promise<void> => {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  };
  try {
    const clip = await renderClip(await readFile(file));
    scratch = await makeHostStagingDir("verify-camera-");
    const clipFile = path.join(scratch, "camera.mjpeg");
    await writeFile(clipFile, clip);
    return {
      ok: true,
      camera: {
        launchArgs: [FAKE_DEVICE, ANSWER_YES, `--use-file-for-fake-video-capture=${clipFile}`],
        granted: true,
        shows: `${value}: ${CLIP_STORY}`,
        dispose
      }
    };
  } catch (error) {
    await dispose();
    return {
      ok: false,
      error: `camera: ${JSON.stringify(value)} could not be read as a picture (${unknownErrorMessage(error)}).`
    };
  }
}
