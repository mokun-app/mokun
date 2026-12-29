import { chmod, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { ensureHarnessOwnedExclude } from "../../workspace/harness-owned-exclude.js";
import { openHarnessOwnedDir } from "../../utils/harness-fs.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";

/** Keep only the most recent N verify screenshots and page PDFs so `.mokun/verify-screenshots`
 *  doesn't grow without bound over a long session. */
const MAX_VERIFY_SCREENSHOTS = 15; // @provenance cap

let lastStamp = 0;

/** A file stamp no other picture of this process has: checks that run side by side ask within one millisecond. */
function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

async function pruneOldScreenshots(dir: string, keep: number): Promise<void> {
  try {
    const files = (await readdir(dir)).filter(
      (f) => f.startsWith("verify-") && /\.(?:png|pdf)$/.test(f)
    );
    if (files.length <= keep) return;
    const withTimes = await Promise.all(
      files.map(async (f) => {
        const full = path.join(dir, f);
        try {
          return { full, mtime: (await stat(full)).mtimeMs };
        } catch {
          return { full, mtime: 0 };
        }
      })
    );
    withTimes.sort((a, b) => b.mtime - a.mtime);
    await Promise.all(
      withTimes.slice(keep).map(({ full }) =>
        rm(full, { force: true }).catch((error: unknown) => {
          noteSuppressedError("verify-screenshots.pruneOldScreenshots", error, "best-effort");
        })
      )
    );
  } catch (error) {
    noteSuppressedError("verify-screenshots.pruneOldScreenshots", error);
  }
}

/** True for a file the screenshot directory holds — pruned, so a step that shows it keeps a durable copy. */
export function isToolScreenshotPath(filePath: string): boolean {
  return filePath.split(path.sep).join("/").includes("/.mokun/verify-screenshots/");
}

/**
 * Where this run's screenshot goes: always when the profile asks for one,
 * otherwise only on failure. Prunes old ones so the directory stays bounded.
 */
export async function planScreenshotPaths(
  workspaceRoot: string,
  profile: { screenshot: boolean; screenshotOnFail: boolean }
): Promise<{ screenshotPath?: string; screenshotPathOnFail?: string }> {
  let shotDir = path.join(workspaceRoot, ".mokun", "verify-screenshots");
  if (profile.screenshot || profile.screenshotOnFail) {
    // A page's pixels can show what the user is signed in to: the directory is the owner's alone
    // (whatever mode the browser gives each file) and stays out of git.
    await ensureHarnessOwnedExclude(workspaceRoot);
    shotDir = await openHarnessOwnedDir(workspaceRoot, ".mokun/verify-screenshots", {
      mode: 0o700
    });
    await chmod(shotDir, 0o700).catch((error: unknown) =>
      noteSuppressedError("verify-screenshots.chmod", error, "best-effort")
    );
    await pruneOldScreenshots(shotDir, MAX_VERIFY_SCREENSHOTS - 1);
  }
  if (profile.screenshot)
    return { screenshotPath: path.join(shotDir, `verify-${nextStamp()}.png`) };
  if (profile.screenshotOnFail) {
    return { screenshotPathOnFail: path.join(shotDir, `verify-fail-${nextStamp()}.png`) };
  }
  return {};
}

/**
 * Writes an image a tool produced into the workspace's bounded screenshot
 * directory, so a follow-up `workspace_read` resolves it and the user can open it.
 */
export async function saveToolScreenshot(
  workspaceRoot: string,
  bytes: Uint8Array
): Promise<string> {
  const { screenshotPath } = await planScreenshotPaths(workspaceRoot, {
    screenshot: true,
    screenshotOnFail: false
  });
  if (!screenshotPath) throw new Error("no place for the screenshot");
  await writeFileAtomicAsync(screenshotPath, bytes, { mode: 0o600 });
  return screenshotPath;
}

/** {@link saveToolScreenshot} for a PDF the browser pane printed of a page. */
export async function saveToolPdf(workspaceRoot: string, bytes: Uint8Array): Promise<string> {
  const { screenshotPath } = await planScreenshotPaths(workspaceRoot, {
    screenshot: true,
    screenshotOnFail: false
  });
  if (!screenshotPath) throw new Error("no place for the PDF");
  const pdfPath = screenshotPath.replace(/\.png$/, ".pdf");
  await writeFileAtomicAsync(pdfPath, bytes, { mode: 0o600 });
  return pdfPath;
}
