import { describe, expect, it } from "vitest";
import { earlierReleases } from "./mac-deltas.mjs";

const release = (version, change = {}) => ({
  tag_name: `v${version}`,
  draft: false,
  prerelease: false,
  assets: [
    { name: "appcast.xml", digest: "sha256:00", browser_download_url: "https://example.test/x" },
    {
      name: `Mokun-${version}.dmg`,
      digest: `sha256:${version}`,
      browser_download_url: `https://example.test/${version}.dmg`
    }
  ],
  ...change
});
const versions = (releases, version, count = 3) =>
  earlierReleases(releases, version, count).map((r) => r.version);

describe("mac-deltas", () => {
  it("starts from the newest releases before this one, by version and not by date", () => {
    const listed = ["1.9.0", "1.2.5", "1.10.0", "1.8.0", "1.11.0"].map((v) => release(v));
    expect(versions(listed, "1.11.0")).toEqual(["1.10.0", "1.9.0", "1.8.0"]);
    expect(versions(listed, "1.9.1", 1)).toEqual(["1.9.0"]);
  });

  it("takes the image's address and checksum from the release", () => {
    expect(earlierReleases([release("1.7.0")], "1.8.0", 3)).toEqual([
      { version: "1.7.0", url: "https://example.test/1.7.0.dmg", sha256: "1.7.0" }
    ]);
  });

  it("skips what nobody can have installed or what cannot be checked", () => {
    const listed = [
      release("1.7.3", { draft: true }),
      release("1.7.2", { prerelease: true }),
      release("1.7.1", { assets: [] }),
      release("1.7.0", { assets: [{ name: "Mokun-1.7.0.dmg", browser_download_url: "x" }] }),
      release("1.6.0", { tag_name: "nightly" }),
      release("1.5.0")
    ];
    expect(versions(listed, "1.8.0")).toEqual(["1.5.0"]);
  });
});
