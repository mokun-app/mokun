import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./design/generate-palette.mjs";
import { functionLengths, importsOf } from "./lib/kotlin-source-scan.mjs";

const ANDROID = path.join(REPO_ROOT, "packages/android-gui");
const MAX_FILE_LINES = 400;
const MAX_FUNCTION_LINES = 80;

/** Module -> the project packages its sources may import (besides its own); tests may also use `testing`. */
const MAY_IMPORT = {
  kit: [],
  design: [],
  client: [],
  speech: [],
  testing: ["client", "speech"],
  app: ["design", "client", "speech"]
};
const MODULE_PACKAGES = ["kit", "design", "client", "speech", "testing", "companion"];

function kotlinFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) kotlinFiles(abs, out);
    else if (name.endsWith(".kt")) out.push(abs);
  }
  return out;
}

const sources = Object.keys(MAY_IMPORT).flatMap((module) =>
  kotlinFiles(path.join(ANDROID, module, "src")).map((file) => ({
    module,
    file,
    rel: path.relative(REPO_ROOT, file),
    isTest: /\/src\/(?:test|androidTest)\//.test(file),
    text: readFileSync(file, "utf8")
  }))
);
const handWritten = sources.filter((s) => !s.file.endsWith(".generated.kt"));

describe("android module boundaries", () => {
  it("finds the sources it guards", () => {
    expect(sources.some((s) => s.module === "kit")).toBe(true);
    expect(sources.some((s) => s.module === "design")).toBe(true);
  });

  it("keeps :kit free of Android and of every other module", () => {
    for (const s of sources.filter((x) => x.module === "kit")) {
      for (const name of importsOf(s.text)) {
        expect(name, `${s.rel} imports ${name}`).not.toMatch(
          /^(android|androidx|com\.google\.android)\./
        );
        expect(name, `${s.rel} imports ${name}`).not.toMatch(/^app\.mokun\.(?!kit\b)/);
      }
    }
  });

  it("lets each module import only the modules below it", () => {
    for (const s of sources) {
      for (const name of importsOf(s.text)) {
        const target = /^app\.mokun\.(\w+)/.exec(name)?.[1];
        if (!target || !MODULE_PACKAGES.includes(target)) continue;
        const own = target === s.module || (target === "companion" && s.module === "app");
        const allowed =
          own ||
          target === "kit" ||
          MAY_IMPORT[s.module].includes(target) ||
          (s.isTest && target === "testing");
        expect(allowed, `${s.rel} imports ${name}`).toBe(true);
      }
    }
  });
});

describe("android regex engine", () => {
  it("keeps the JVM-only (?U) flag behind its one owner", () => {
    for (const s of handWritten.filter((x) => !x.rel.endsWith("/UnicodeRegex.kt"))) {
      expect(s.text.includes("(?U)"), s.rel).toBe(false);
    }
  });
});

describe("android lazy lists", () => {
  it("keys rows through keyedItems, so a repeated id from the computer never crashes a list", () => {
    for (const s of handWritten.filter(
      (x) => !x.isTest && !x.rel.endsWith("/components/KeyedItems.kt")
    )) {
      for (const [call] of s.text.matchAll(/\bitems(?:Indexed)?\([^\n]*key = \{[^\n]*/g)) {
        expect(call, s.rel).toMatch(/key = \{ (?:it|index, _ -> index) \}/);
      }
    }
  });
});

describe("android size limits", () => {
  it("keeps hand-written files within the line limit", () => {
    for (const s of handWritten) {
      expect(s.text.split("\n").length, s.rel).toBeLessThanOrEqual(MAX_FILE_LINES);
    }
  });

  it("keeps hand-written functions within the line limit", () => {
    for (const s of handWritten) {
      for (const fn of functionLengths(s.text)) {
        expect(fn.length, `${s.rel}:${fn.line} ${fn.name}`).toBeLessThanOrEqual(MAX_FUNCTION_LINES);
      }
    }
  });
});

describe("kotlin source scan", () => {
  it("reads imports and ignores a name inside a comment or string", () => {
    const text =
      'import android.os.Bundle\nimport app.mokun.kit.Rule\n// import androidx.fake.Nope\nval s = "import x.y"\n';
    expect(importsOf(text)).toEqual(["android.os.Bundle", "app.mokun.kit.Rule"]);
  });

  it("measures block and expression bodies and skips braces in strings", () => {
    const text = [
      "class A {",
      "    fun block(): Int {",
      '        val s = "}"',
      "        return 1",
      "    }",
      "",
      "    fun expr(x: Int) =",
      "        x + 1",
      "",
      "    fun one() = 2",
      "}",
      "",
      "fun top() = 3",
      "",
      "class B {",
      "    val x = 1",
      "}"
    ].join("\n");
    const found = Object.fromEntries(functionLengths(text).map((f) => [f.name, f.length]));
    expect(found).toEqual({ block: 4, expr: 2, one: 1, top: 1 });
  });
});

describe("android app shell contract", () => {
  const app = path.join(ANDROID, "app/src/main");
  const read = (rel) => readFileSync(path.join(app, rel), "utf8");

  it("forbids backup, cleartext and a missing locale list", () => {
    const manifest = read("AndroidManifest.xml");
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain("@xml/data_extraction_rules");
    expect(manifest).toContain("@xml/network_security_config");
    expect(manifest).toContain("@xml/locales_config");
    expect(read("res/xml/network_security_config.xml")).toContain(
      'cleartextTrafficPermitted="false"'
    );
    expect(read("res/xml/network_security_config.xml")).not.toContain(
      'cleartextTrafficPermitted="true"'
    );
  });

  it("excludes every data domain from cloud backup and device transfer", () => {
    const rules = read("res/xml/data_extraction_rules.xml");
    for (const section of ["cloud-backup", "device-transfer"]) {
      const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(rules)?.[1] ?? "";
      for (const domain of ["root", "file", "database", "sharedpref", "external"]) {
        expect(body, `${section} ${domain}`).toContain(`<exclude domain="${domain}" />`);
      }
      expect(body).not.toContain("<include");
    }
  });

  it("lists exactly the languages of the UI locale contract", () => {
    const contract = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/ui-locale.json"), "utf8")
    );
    const listed = [...read("res/xml/locales_config.xml").matchAll(/android:name="([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(listed.sort()).toEqual([...contract.locales].sort());
  });

  it("carries every text in every language, as the same kind and with the same placeholders", () => {
    const res = path.join(app, "res");
    const texts = (dir) => {
      const found = {};
      for (const file of readdirSync(path.join(res, dir)).filter((f) => f.startsWith("strings"))) {
        const xml = readFileSync(path.join(res, dir, file), "utf8");
        for (const [, kind, name, attrs, body] of xml.matchAll(
          /<(string|plurals)\s+name="([^"]+)"([^>]*)>([\s\S]*?)<\/\1>/g
        )) {
          if (attrs.includes('translatable="false"')) continue;
          const slots = [...new Set(body.match(/%\d+\$[a-z]/g) ?? [])].sort().join(" ");
          found[`${kind} ${name}`] = slots;
        }
      }
      return found;
    };
    const english = texts("values");
    expect(Object.keys(english).length).toBeGreaterThan(0);
    const locales = readdirSync(res).filter(
      (d) =>
        d.startsWith("values-") &&
        readdirSync(path.join(res, d)).some((f) => f.startsWith("strings"))
    );
    expect(locales.length).toBe(5);
    for (const dir of locales) expect(texts(dir), dir).toEqual(english);
  });

  it("never calls the phone an iPhone", () => {
    const res = path.join(app, "res");
    const hits = [];
    for (const dir of readdirSync(res).filter((d) => d.startsWith("values")))
      for (const file of readdirSync(path.join(res, dir)).filter((f) => f.startsWith("strings")))
        for (const line of readFileSync(path.join(res, dir, file), "utf8").split("\n"))
          if (/iPhone|iPad|\biOS\b/.test(line)) hits.push(`${dir}/${file}: ${line.trim()}`);
    expect(hits).toEqual([]);
  });

  it("verifies aapt2 on the Linux runner as well as on a Mac", () => {
    const list = readFileSync(path.join(ANDROID, "gradle/verification-metadata.xml"), "utf8");
    const systems = [...list.matchAll(/<artifact name="aapt2-[\d.-]+-(\w+)\.jar">/g)].map(
      (m) => m[1]
    );
    expect(systems.sort()).toEqual(["linux", "osx"]);
  });

  it("pins the Gradle distribution by checksum", () => {
    const props = readFileSync(
      path.join(ANDROID, "gradle/wrapper/gradle-wrapper.properties"),
      "utf8"
    );
    expect(props).toMatch(/^distributionSha256Sum=[0-9a-f]{64}$/m);
  });
});

describe("google play listing", () => {
  const LISTING = path.join(ANDROID, "store/listing");
  const LIMITS = {
    "title.txt": 30,
    "short_description.txt": 80,
    "full_description.txt": 4000,
    "release_notes.txt": 500
  };

  it("has every text in every language of the app, within Play's limits", () => {
    const languages = readdirSync(LISTING);
    const locales = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/ui-locale.json"), "utf8")
    );
    expect(languages).toHaveLength(locales.locales.length);
    for (const language of languages) {
      for (const [file, limit] of Object.entries(LIMITS)) {
        const text = readFileSync(path.join(LISTING, language, file), "utf8").trim();
        expect(text.length, `${language}/${file}`).toBeGreaterThan(0);
        expect(text.length, `${language}/${file}`).toBeLessThanOrEqual(limit);
      }
    }
  });
});
