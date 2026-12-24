import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { MotionDeclarations } from "./artifact-motion-sound.js";

const page = vi.hoisted(() => ({
  opened: 0,
  outcome: null as MotionDeclarations | null | Error
}));

vi.mock("../browser-verify/render-export.js", () => ({
  withArtifactPage: async () => {
    page.opened += 1;
    if (page.outcome instanceof Error) throw page.outcome;
    return page.outcome;
  }
}));

const {
  motionSoundtrackFor,
  pageContentKey,
  pageDeclaresSound,
  pageHasSound,
  resetMotionSoundtracks,
  sourceDeclaresSound
} = await import("./artifact-motion-sound.js");

const KIT = path.resolve(import.meta.dirname, "../../../design-pack/parts/motion-kit.js");

const declared: MotionDeclarations = {
  duration: 2,
  scenes: [{ id: "intro", at: 0 }],
  sounds: [{ name: "pop", at: 0.5, gain: 1, pan: 0 }],
  score: null
};

const FILM = `<script src="vendor/motion-kit.js"></script><script>
  const tl = anime.createTimeline({ autoplay: false });
  MokunMotion.sfx("pop", 0.5);
  MokunMotion.register(tl);
</script>`;

beforeEach(() => {
  page.opened = 0;
  page.outcome = declared;
  resetMotionSoundtracks();
});

describe("what counts as a page that declares sound", () => {
  it("is a call of sfx or music, or the score script", () => {
    expect(sourceDeclaresSound(`MokunMotion.sfx("pop", 1)`)).toBe(true);
    expect(sourceDeclaresSound(`MokunMotion . music({ style: "lofi", bpm: 90 })`)).toBe(true);
    expect(sourceDeclaresSound(`<script type="text/vnd.abc" id="mokun-score">X:1</script>`)).toBe(
      true
    );
    expect(sourceDeclaresSound(`MokunMotion.register(tl); MokunMotion.beat(2)`)).toBe(false);
  });

  it("ignores comments, and the kit itself declares nothing", () => {
    expect(sourceDeclaresSound(`// MokunMotion.sfx("pop", 1)\n/* MokunMotion.music() */`)).toBe(
      false
    );
    expect(sourceDeclaresSound(`<!-- MokunMotion.sfx("pop", 1) -->`)).toBe(false);
    expect(sourceDeclaresSound(readFileSync(KIT, "utf8"))).toBe(false);
  });

  it("looks into the scripts the page loads from its own folder", () => {
    const dir = makeTempDirSync("mokun-sound-scan-");
    writeFileSync(path.join(dir, "build.js"), `MokunMotion.sfx("whoosh", 1);`);
    writeFileSync(path.join(dir, "other.js"), `console.log(1);`);
    expect(pageDeclaresSound(`<script src="build.js"></script>`, dir)).toBe(true);
    expect(pageDeclaresSound(`<script src="other.js"></script>`, dir)).toBe(false);
    expect(pageDeclaresSound(`<script src="../build.js"></script>`, dir)).toBe(false);
    expect(pageDeclaresSound(`<script src="https://cdn.example/x.js"></script>`, dir)).toBe(false);
  });

  it("does not read a script that a link in the folder points outside of", () => {
    const base = makeTempDirSync("mokun-sound-link-");
    const dir = path.join(base, "page");
    mkdirSync(dir);
    writeFileSync(path.join(base, "outside.js"), `MokunMotion.sfx("whoosh", 1);`);
    symlinkSync(path.join(base, "outside.js"), path.join(dir, "build.js"));
    expect(pageDeclaresSound(`<script src="build.js"></script>`, dir)).toBe(false);
  });

  it("is cached per page version", () => {
    const dir = makeTempDirSync("mokun-sound-has-");
    const file = path.join(dir, "index.html");
    writeFileSync(file, FILM);
    const stat = { mtimeMs: 1, size: FILM.length };
    expect(pageHasSound(file, stat)).toBe(true);
    writeFileSync(file, "<p>silent</p>");
    expect(pageHasSound(file, stat)).toBe(true);
    expect(pageHasSound(file, { mtimeMs: 2, size: 13 })).toBe(false);
  });
});

describe("the key of a page version", () => {
  it("changes with the page and with the scripts it loads", () => {
    const dir = makeTempDirSync("mokun-sound-key-");
    mkdirSync(path.join(dir, "vendor"));
    writeFileSync(path.join(dir, "vendor", "motion-kit.js"), "kit v1");
    writeFileSync(path.join(dir, "film.js"), "film v1");
    const html = `<script src="vendor/motion-kit.js"></script><script src="film.js"></script>`;
    const first = pageContentKey(html, dir);
    expect(pageContentKey(html, dir)).toBe(first);
    expect(pageContentKey(html + " ", dir)).not.toBe(first);
    writeFileSync(path.join(dir, "film.js"), "film v2");
    expect(pageContentKey(html, dir)).not.toBe(first);
  });
});

describe("motionSoundtrackFor", () => {
  const dir = makeTempDirSync("mokun-sound-film-");

  it("renders the declared sound once for a page version, whoever asks", async () => {
    const [preview, exported] = await Promise.all([
      motionSoundtrackFor(FILM, dir),
      motionSoundtrackFor(FILM, dir)
    ]);
    expect(page.opened).toBe(1);
    expect(preview?.wav.toString("ascii", 0, 4)).toBe("RIFF");
    // 2 s of 48 kHz 16-bit stereo, plus the 44-byte header.
    expect(preview?.wav.length).toBe(44 + 2 * 48000 * 4);
    expect(preview?.duration).toBe(2);
    expect(exported).toBe(preview);
    await motionSoundtrackFor(FILM, dir);
    expect(page.opened).toBe(1);
    await motionSoundtrackFor(`${FILM}<!-- v2 -->`, dir);
    expect(page.opened).toBe(2);
  });

  it("opens no page for code that declares nothing", async () => {
    expect(await motionSoundtrackFor("<p>no sound</p>", dir)).toBeNull();
    expect(page.opened).toBe(0);
  });

  it("is null when the page, once open, declares nothing to play", async () => {
    page.outcome = null;
    expect(await motionSoundtrackFor(FILM, dir)).toBeNull();
  });

  it("does not remember a failure", async () => {
    page.outcome = new Error("renderer crashed");
    await expect(motionSoundtrackFor(FILM, dir)).rejects.toThrow("renderer crashed");
    page.outcome = declared;
    expect((await motionSoundtrackFor(FILM, dir))?.duration).toBe(2);
    expect(page.opened).toBe(2);
  });
});
