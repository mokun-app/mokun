/**
 * Everything that ships, as one flat list: npm packages (bundle lockfile + the
 * Tauri and terminal clients' closures in the root lockfile), Rust crates (`cargo metadata`),
 * Swift packages (Package.resolved), Python wheels and the non-lockfile assets
 * (`third-party-assets.json`, `scripts/*-pin.json`, the design pack pin).
 *
 * A component: { id, name, version, license, ecosystem, type, scope, ships[],
 *   source?, pin?, note?, texts[{file, text}], textShips? }
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const RES = path.join(ROOT, "packages/swift-gui/Mokun/Resources");
const LICENSE_FILE = /^(licen[sc]es?|copying|notice|unlicense|copyright)([-_.].*)?$/i;
const MAX_TEXT_BYTES = 200_000;

const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), "utf8"));

/** License / NOTICE files directly inside a directory, as {file, text}. */
export function readLicenseFiles(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir)
    .filter((entry) => LICENSE_FILE.test(entry))
    .map((entry) => path.join(dir, entry))
    .filter((file) => statSync(file).isFile() && statSync(file).size <= MAX_TEXT_BYTES)
    .sort()
    .map((file) => ({ file: path.basename(file), text: readFileSync(file, "utf8") }));
}

function npmPurl(name, version) {
  return `pkg:npm/${name.startsWith("@") ? `%40${name.slice(1)}` : name}@${version}`;
}

function nameOfLockKey(key) {
  return key.slice(key.lastIndexOf("node_modules/") + "node_modules/".length);
}

let installedIndex;
/** name@version -> directory, for every package the root install has on disk. */
function installedDir(name, version) {
  if (!installedIndex) {
    installedIndex = new Map();
    const hidden = path.join(ROOT, "node_modules/.package-lock.json");
    const packages = existsSync(hidden) ? JSON.parse(readFileSync(hidden, "utf8")).packages : {};
    for (const [key, entry] of Object.entries(packages)) {
      if (key.includes("node_modules/"))
        installedIndex.set(`${nameOfLockKey(key)}@${entry.version}`, path.join(ROOT, key));
    }
  }
  return installedIndex.get(`${name}@${version}`);
}

function npmComponent(key, entry, { ships, textDirs }) {
  const name = nameOfLockKey(key);
  let texts = [];
  for (const dir of [...textDirs, installedDir(name, entry.version)].filter(Boolean)) {
    const pkgJson = path.join(dir, "package.json");
    if (existsSync(pkgJson) && readJson(path.relative(ROOT, pkgJson)).version === entry.version) {
      texts = readLicenseFiles(dir);
      break;
    }
  }
  return {
    id: npmPurl(name, entry.version),
    name,
    version: entry.version,
    license: entry.license,
    ecosystem: "npm",
    type: "library",
    scope: entry.optional ? "optional" : "required",
    ships,
    texts
  };
}

/** The bundle lockfile is the Mac/Tauri runtime's production tree. */
export function collectBundleNpm(lock = readJson("scripts/bundle-package-lock.json")) {
  const out = [];
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key.includes("node_modules/") || entry.link || nameOfLockKey(key).startsWith("@mokun/"))
      continue;
    out.push(
      npmComponent(key, entry, {
        ships: ["mac", "tauri"],
        textDirs: [path.join(RES, "runtime", key), path.join(ROOT, key)]
      })
    );
  }
  return out;
}

/** Resolve `name` as Node would from the package at `from` ('' is the root). */
function resolveLockKey(lock, from, name) {
  let base = from;
  for (;;) {
    const candidate = `${base ? `${base}/` : ""}node_modules/${name}`;
    if (lock.packages[candidate]) return candidate;
    if (!base) return null;
    const cut = base.lastIndexOf("/node_modules/");
    base = cut < 0 ? "" : base.slice(0, cut);
  }
}

/** Production closure of the Tauri client's dependencies in the root lockfile. */
export function collectTauriNpm(lock) {
  return collectWorkspaceNpm("apps/tauri-gui", ["tauri"], lock);
}

/** The terminal client is bundled into one file that every desktop app carries. */
export function collectTuiNpm(lock) {
  return collectWorkspaceNpm("apps/tui", ["mac", "tauri"], lock);
}

function collectWorkspaceNpm(workspace, ships, lock = readJson("package-lock.json")) {
  const seen = new Set();
  const queue = [];
  const enqueue = (from, deps) => {
    for (const name of Object.keys(deps ?? {})) {
      const key = resolveLockKey(lock, from, name);
      if (key && !seen.has(key)) {
        seen.add(key);
        queue.push(key);
      }
    }
  };
  enqueue(workspace, readJson(`${workspace}/package.json`).dependencies);
  while (queue.length > 0) {
    const key = queue.shift();
    const entry = lock.packages[key];
    for (const deps of [entry.dependencies, entry.optionalDependencies, entry.peerDependencies]) {
      enqueue(key, deps);
    }
  }
  return [...seen].map((key) =>
    npmComponent(key, lock.packages[key], { ships, textDirs: [path.join(ROOT, key)] })
  );
}

/** Rust programs that ship: the Tauri shell and the Windows setup program (`installer/`). */
const SHIPPED_CARGO_MANIFESTS = [
  "apps/tauri-gui/src-tauri/Cargo.toml",
  "apps/tauri-gui/installer/setup/Cargo.toml"
];

/** Crates reachable through normal dependencies; the rest of each Cargo.lock is build/dev-only. */
export function collectCrates() {
  const byId = new Map();
  for (const manifest of SHIPPED_CARGO_MANIFESTS) {
    for (const crate of cratesOf(path.join(ROOT, manifest))) {
      const known = byId.get(crate.id);
      if (!known || (known.scope === "excluded" && crate.scope === "required"))
        byId.set(crate.id, crate);
    }
  }
  return [...byId.values()];
}

function cratesOf(manifest) {
  const meta = JSON.parse(
    execFileSync(
      "cargo",
      ["metadata", "--offline", "--locked", "--format-version", "1", "--manifest-path", manifest],
      {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024
      }
    )
  );
  const nodes = new Map(meta.resolve.nodes.map((node) => [node.id, node]));
  const root = meta.resolve.root ?? meta.packages.find((pkg) => pkg.manifest_path === manifest)?.id;
  const shipped = new Set();
  const walk = (id) => {
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((kind) => kind.kind === null) && !shipped.has(dep.pkg)) {
        shipped.add(dep.pkg);
        walk(dep.pkg);
      }
    }
  };
  walk(root);
  return meta.packages
    .filter((pkg) => pkg.id !== root && pkg.source)
    .map((pkg) => ({
      id: `pkg:cargo/${pkg.name}@${pkg.version}`,
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? (pkg.license_file ? `LicenseRef-${pkg.name}` : undefined),
      ecosystem: "cargo",
      type: "library",
      scope: shipped.has(pkg.id) ? "required" : "excluded",
      ships: shipped.has(pkg.id) ? ["tauri"] : [],
      source: pkg.repository ?? undefined,
      texts: readLicenseFiles(path.dirname(pkg.manifest_path))
    }));
}

function swiftComponents(assets) {
  const resolved = JSON.parse(
    readFileSync(
      path.join(
        ROOT,
        "packages/swift-gui/Mokun.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"
      ),
      "utf8"
    )
  );
  const derived = path.join(os.homedir(), "Library/Developer/Xcode/DerivedData");
  return resolved.pins.map((pin) => {
    const linked = assets.swift.linked.includes(pin.identity);
    const checkouts = existsSync(derived)
      ? readdirSync(derived)
          .filter((dir) => dir.startsWith("Mokun-"))
          .map((dir) =>
            path.join(derived, dir, "SourcePackages/checkouts", path.basename(pin.location, ".git"))
          )
      : [];
    const dir = checkouts.find((candidate) => existsSync(candidate));
    return {
      id: `pkg:swift/${pin.identity}@${pin.state.version}`,
      name: pin.identity,
      version: pin.state.version,
      license: assets.swift.licenses[pin.identity],
      ecosystem: "swift",
      type: "library",
      scope: linked ? "required" : "excluded",
      ships: linked ? ["mac"] : [],
      source: pin.location,
      texts: dir ? readLicenseFiles(dir) : []
    };
  });
}

function pinValue(spec) {
  const [file, dotted] = spec.split("#");
  return dotted.split(".").reduce((value, key) => value[key], readJson(`scripts/${file}`));
}

function brewDir(formula) {
  const cellar = path.join("/opt/homebrew/Cellar", formula);
  if (!existsSync(cellar)) return undefined;
  const versions = readdirSync(cellar).sort();
  return versions.length > 0
    ? { dir: path.join(cellar, versions.at(-1)), version: versions.at(-1) }
    : undefined;
}

function readTextFiles(specs) {
  const texts = [];
  for (const spec of specs) {
    const [kind, rest] = [spec.slice(0, spec.indexOf(":")), spec.slice(spec.indexOf(":") + 1)];
    if (kind === "brew") texts.push(...readLicenseFiles(brewDir(rest)?.dir ?? ""));
    else if (kind === "node") {
      texts.push(
        ...readLicenseFiles(path.dirname(path.dirname(realpathSync(process.execPath)))).filter(
          (t) => t.file === rest
        )
      );
    } else {
      const base = kind === "res" ? RES : ROOT;
      const file = path.join(base, rest);
      if (existsSync(file))
        texts.push({ file: path.basename(file), text: readFileSync(file, "utf8") });
    }
  }
  return texts;
}

/**
 * The licence texts an asset declares; `{file#path}` in a spec is a value of a
 * pin. A declared text that is not there stops the run, because the list would
 * otherwise lose it without a word.
 */
function declaredTexts(asset) {
  return asset.textFiles.flatMap((declared) => {
    const spec = declared.replace(/\{([^}]+)\}/g, (_, value) => String(pinValue(value)));
    const texts = readTextFiles([spec]);
    if (texts.length === 0) {
      throw new Error(`third-party-assets: ${asset.name} declares ${spec}, which is not there`);
    }
    return texts;
  });
}

function assetComponents(assets) {
  return assets.components.map((asset) => {
    const brew = asset.brew ? brewDir(asset.brew) : undefined;
    const version =
      asset.version ?? (asset.versionFrom ? String(pinValue(asset.versionFrom)) : brew?.version);
    if (!version) throw new Error(`third-party-assets: no version for ${asset.name}`);
    return {
      id: `mokun:asset/${asset.name}@${version}`,
      name: asset.name,
      version,
      license: asset.license,
      ecosystem: "asset",
      type: asset.type,
      scope: asset.ships.length > 0 ? "required" : "excluded",
      ships: asset.ships,
      source: asset.source,
      pin: asset.pin,
      note: asset.note,
      textShips: asset.textShips,
      texts: declaredTexts(asset)
    };
  });
}

function pythonComponents(assets) {
  const pins = readJson("scripts/python-packages-pin.json").packages;
  return Object.entries(pins).map(([name, pin]) => {
    const license = assets.python.licenses[name];
    if (!license)
      throw new Error(`third-party-assets: no licence recorded for python package ${name}`);
    return {
      id: `pkg:pypi/${name}@${pin.version}`,
      name,
      version: pin.version,
      license,
      ecosystem: "pypi",
      type: "library",
      scope: "required",
      ships: assets.python.ships,
      pin: "python-packages-pin.json",
      textShips: "the wheel's dist-info licence files ship inside the bundled Python",
      texts: []
    };
  });
}

/** Design pack sources, derived works, template origins and authored systems. */
function designPackComponents() {
  const pin = readJson("scripts/design-pack-pin.json");
  const out = [];
  const add = (name, version, license, source, texts, note) =>
    out.push({
      id: `mokun:design-pack/${name}@${version}`,
      name: `design pack: ${name}`,
      version,
      license,
      ecosystem: "design-pack",
      type: "data",
      scope: "required",
      ships: ["mac", "tauri"],
      source,
      pin: "design-pack-pin.json",
      note,
      textShips: "design-pack/NOTICE.md and design-pack/licenses/ (scripts/stage-design-pack.mjs)",
      texts
    });
  for (const [id, source] of Object.entries(pin.sources)) {
    add(
      id,
      source.revision,
      source.license,
      `https://github.com/${source.repo}`,
      readTextFiles([`res:runtime/design-pack/licenses/${id}-LICENSE`])
    );
  }
  for (const derived of pin.derived) {
    add(
      derived.name,
      derived.revision,
      derived.license,
      `https://github.com/${derived.repo}`,
      [],
      "derived work, rewritten for Mokun"
    );
  }
  const origins = new Map();
  for (const template of pin.templates)
    if (template.origin) origins.set(template.origin.repo, template.origin.license);
  for (const [repo, license] of origins)
    add(repo, "pinned template", license, `https://github.com/${repo}`, []);
  const systemsDir = path.join(ROOT, "packages/runtime/design-pack/design-systems");
  for (const id of readdirSync(systemsDir)) {
    const sourceFile = path.join(systemsDir, id, "source.json");
    if (!existsSync(sourceFile)) continue;
    const source = JSON.parse(readFileSync(sourceFile, "utf8"));
    add(
      `${id} (design system)`,
      source.revision,
      source.license,
      `https://github.com/${source.repo}`,
      readLicenseFiles(path.join(systemsDir, id))
    );
  }
  return out;
}

export function collectAll() {
  const assets = readJson("scripts/release/third-party-assets.json");
  const merged = new Map();
  for (const component of [...collectBundleNpm(), ...collectTauriNpm(), ...collectTuiNpm()]) {
    const known = merged.get(component.id);
    if (!known) merged.set(component.id, component);
    else known.ships = [...new Set([...known.ships, ...component.ships])].sort();
  }
  for (const component of merged.values()) {
    component.license ??= assets.licenseOverrides[`${component.name}@${component.version}`];
  }
  return [
    ...merged.values(),
    ...collectCrates(),
    ...swiftComponents(assets),
    ...assetComponents(assets),
    ...pythonComponents(assets),
    ...designPackComponents()
  ];
}
