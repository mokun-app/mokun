import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { resolveEcosystemTest } from "./project-test-ecosystems.js";
import { resolveProjectTestCommand } from "./project-test-resolve.js";

function project(files: Record<string, string>, executables: string[] = []): string {
  const root = makeTempDirSync("mokun-eco-");
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), content);
  }
  for (const rel of executables) chmodSync(path.join(root, rel), 0o755);
  return root;
}

const installed =
  (...names: string[]) =>
  async (name: string) =>
    names.includes(name) ? `/usr/local/bin/${name}` : null;

describe("resolveEcosystemTest", () => {
  it("runs Ruby tests through Bundler: rake test, or rspec for a spec suite", async () => {
    expect(
      await resolveEcosystemTest(
        project({ Gemfile: "", Rakefile: "", "test/a_test.rb": "" }),
        installed("bundle")
      )
    ).toMatchObject({ command: "bundle", args: ["exec", "rake", "test"] });
    expect(
      await resolveEcosystemTest(
        project({ Gemfile: "", ".rspec": "", "spec/a_spec.rb": "" }),
        installed("bundle")
      )
    ).toMatchObject({ args: ["exec", "rspec"] });
    expect(
      await resolveEcosystemTest(
        project({ Gemfile: "", Rakefile: "", "test/a_test.rb": "" }),
        installed()
      )
    ).toMatchObject({
      skipped: true,
      skipReason: "Gemfile present but bundler is not installed"
    });
  });

  it("runs Maven offline, preferring the project's wrapper", async () => {
    const wrapped = project({ "pom.xml": "<project/>", mvnw: "#!/bin/sh\n" }, ["mvnw"]);
    expect(await resolveEcosystemTest(wrapped, installed("mvn"))).toMatchObject({
      command: path.join(wrapped, "mvnw"),
      args: ["-o", "-B", "-q", "test"]
    });
  });

  it("runs Gradle offline, with allTests for a Kotlin Multiplatform build", async () => {
    const jvm = project({ "build.gradle.kts": 'plugins { kotlin("jvm") }' }, []);
    expect(await resolveEcosystemTest(jvm, installed("gradle"))).toMatchObject({
      args: ["--offline", "--no-daemon", "test"]
    });
    const kmp = project(
      {
        "settings.gradle.kts": "",
        gradlew: "#!/bin/sh\n",
        "lib/build.gradle.kts": 'plugins { kotlin("multiplatform") }'
      },
      ["gradlew"]
    );
    expect(await resolveEcosystemTest(kmp, installed())).toMatchObject({
      command: path.join(kmp, "gradlew"),
      args: ["--offline", "--no-daemon", "allTests"]
    });
  });

  it("runs dotnet test on the solution without a restore, and PHPUnit from vendor", async () => {
    expect(
      await resolveEcosystemTest(
        project({ "App.sln": "", "src/App/App.csproj": "" }),
        installed("dotnet")
      )
    ).toMatchObject({ command: "dotnet", args: ["test", "App.sln", "--no-restore", "--nologo"] });
    const php = project({ "phpunit.xml.dist": "<phpunit/>", "vendor/bin/phpunit": "#!/bin/sh\n" }, [
      "vendor/bin/phpunit"
    ]);
    expect(await resolveEcosystemTest(php, installed())).toMatchObject({
      command: path.join(php, "vendor/bin/phpunit"),
      label: "phpunit"
    });
    expect(await resolveEcosystemTest(project({ "phpunit.xml": "" }), installed())).toMatchObject({
      skipped: true
    });
  });

  it("leaves an Xcode app's tests to the simulator instead of swift test", async () => {
    expect(
      await resolveEcosystemTest(
        project({ "Package.swift": "", "App.xcodeproj/project.pbxproj": "" }),
        installed("swift")
      )
    ).toMatchObject({ skipped: true });
    expect(
      await resolveEcosystemTest(project({ "Package.swift": "" }), installed("swift"))
    ).toMatchObject({
      command: "swift",
      args: ["test"]
    });
  });

  it("finds nothing in a folder without any of these markers", async () => {
    expect(
      await resolveEcosystemTest(project({ "README.md": "" }), installed("bundle", "mvn"))
    ).toBeNull();
  });
});

describe("pytest marker", () => {
  it("does not read a tests folder without Python files as a pytest project", async () => {
    const php = project(
      { "phpunit.xml.dist": "", "tests/unit/AppTest.php": "", "vendor/bin/phpunit": "" },
      ["vendor/bin/phpunit"]
    );
    expect(await resolveProjectTestCommand(php, { checkCommands: [] })).toMatchObject({
      label: "phpunit"
    });
  });
});
