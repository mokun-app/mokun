import { describe, expect, it } from "vitest";

import { PACKAGE_REGISTRY_HOSTS } from "./network-policy.js";

/**
 * Why each host is admitted. Most serve static files from their own storage and
 * never fetch a third-party origin named in the request; a host that does is
 * recorded as such, because the allowlist is not an exfiltration barrier.
 */
const HOST_JUSTIFICATION: Record<string, string> = {
  "registry.npmjs.org": "static package index and tarballs; unknown names 404",
  "registry.yarnpkg.com": "mirror of the npm registry; unknown names 404",
  "pypi.org": "static simple index; unknown names 404",
  "files.pythonhosted.org": "content-addressed wheel and sdist storage",
  "github.com": "first-party git/tarball host; no outbound fetch on request",
  "codeload.github.com": "archive downloads of repositories on github.com",
  "objects.githubusercontent.com": "release asset storage behind github.com redirects",
  "release-assets.githubusercontent.com": "release asset storage behind github.com redirects",
  "raw.githubusercontent.com": "static raw file storage of github.com repositories",
  "proxy.golang.org":
    "fetches third-party origins on request (proxy resolves unknown module paths); exfil class is already open via github.com CONNECT, so the allowlist limits but does not prevent exfiltration",
  "sum.golang.org":
    "checksum database; same caveat as proxy.golang.org (looks up module paths on request)",
  "crates.io": "static crate downloads; unknown names 404",
  "static.crates.io": "static crate file storage",
  "index.crates.io": "static sparse index; unknown names 404",
  "repo.maven.apache.org": "static artifact repository; unknown paths 404",
  "repo1.maven.org": "static artifact repository; unknown paths 404",
  "services.gradle.org": "static distribution downloads",
  "downloads.gradle.org": "static distribution downloads",
  "plugins.gradle.org": "static plugin portal; unknown paths 404",
  "plugins-artifacts.gradle.org": "static plugin artifact storage",
  "dl.google.com": "static Android/SDK download storage",
  "rubygems.org": "static gem downloads; unknown names 404",
  "index.rubygems.org": "static compact index; unknown names 404",
  "api.nuget.org":
    "static NuGet service index, flat package container and vulnerability feed; unknown ids 404",
  "globalcdn.nuget.org": "static NuGet package and metadata storage behind api.nuget.org",
  "repo.packagist.org":
    "static Composer metadata (p2 JSON); archives it points to come from listed hosts or are refused",
  "archive.ubuntu.com": "static distribution archive",
  "security.ubuntu.com": "static distribution archive",
  "ports.ubuntu.com": "static distribution archive",
  "mirrors.fedoraproject.org": "metalink listing of fixed mirrors, no origin fetch",
  "download.fedoraproject.org": "redirector to fixed mirrors, no origin fetch",
  "dl.fedoraproject.org": "static distribution storage",
  "kojipkgs.fedoraproject.org": "static build artifact storage",
  "mirrors.rpmfusion.org": "metalink listing of fixed mirrors, no origin fetch",
  "download1.rpmfusion.org": "static repository storage",
  "download2.rpmfusion.org": "static repository storage",
  "cloud.r-project.org": "CRAN's CDN mirror: static package index and source/binary archives",
  "cran.r-project.org": "CRAN's main site: static package index and archives; unknown names 404",
  "packagemanager.posit.co":
    "Posit Package Manager: package index and binary archives of fixed snapshots; unknown names 404"
};

describe("PACKAGE_REGISTRY_HOSTS", () => {
  it("has a justification for every host and none for a host that is gone", () => {
    expect([...PACKAGE_REGISTRY_HOSTS].sort()).toEqual(Object.keys(HOST_JUSTIFICATION).sort());
  });

  it("records every host that fetches third-party origins on request", () => {
    for (const host of ["proxy.golang.org", "sum.golang.org"]) {
      expect(HOST_JUSTIFICATION[host]).toMatch(/on request|looks up module paths on request/);
    }
  });
});
