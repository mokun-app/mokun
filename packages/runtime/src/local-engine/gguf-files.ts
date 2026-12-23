/**
 * Which models a folder or repository of GGUF files holds. Publishers lay them
 * out differently (one folder per version, all files side by side, split into
 * parts, helpers in between), and the names are all there is before a header
 * was read; the header (`gguf-header.ts`, `general.type`) has the last word.
 */

export interface GgufFile {
  /** Path in the repository, with `/`. */
  path: string;
  size: number;
  sha256?: string;
}

/** One version of a model: what is loaded together. */
export interface GgufVersion {
  /** What tells it from the repository's other versions (`UD-Q4_K_XL`); empty when there is nothing to tell. */
  label: string;
  /** The quantization alone (`Q4_K_XL`), as users know it. */
  quant?: string;
  /** Bits per weight the name promises. */
  bits?: number;
  /** All parts, the first one first: that is the one the engine opens. */
  files: GgufFile[];
  size: number;
}

export interface GgufRepository {
  versions: GgufVersion[];
  /** Files that let the model see images, best first. */
  projectors: GgufFile[];
  /** Small models that speed the big one up. */
  drafts: GgufFile[];
}

const PART = /-(\d{5})-of-(\d{5})$/;
/** Quantization or precision at the end of a file name. */
const QUANT =
  /(?:^|[-_.])((?:IQ|Q)(\d+)(?:_[A-Z0-9]+)*|BF16|F16|FP16|F32|(?:NV|MX)FP(\d+)(?:_[A-Z0-9]+)*)$/i;
/** File name conventions of the llama.cpp tools, not words of any text. */
const PROJECTOR_NAME = "mmproj";
const DRAFT_NAMES: ReadonlySet<string> = new Set(["mtp", "dflash", "dspark", "eagle3", "draft"]);
const PIECE_NAMES: ReadonlySet<string> = new Set(["lora", "imatrix", "ngram", "engram", "ple"]);

const nameParts = (name: string) => name.toLowerCase().split(/[-_.]/);

function stemOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.gguf$/i, "");
}

function bitsOf(match: RegExpExecArray): number {
  const digits = match[2] ?? match[3];
  if (digits) return Number(digits);
  return /32$/.test(match[1]!) ? 32 : 16;
}

type Role = "weights" | "projector" | "draft" | "piece";

function roleOf(path: string): Role {
  const folders = path.toLowerCase().split("/").slice(0, -1);
  const parts = nameParts(stemOf(path));
  if (parts.includes(PROJECTOR_NAME)) return "projector";
  // Only in front: "…-MTP-Q4_K_M" is a whole model that carries its draft.
  if (DRAFT_NAMES.has(parts[0]!) || folders.some((folder) => DRAFT_NAMES.has(folder))) {
    return "draft";
  }
  const names = [...parts, ...folders];
  return names.some((name) => PIECE_NAMES.has(name)) ? "piece" : "weights";
}

const plain = (name: string) => nameParts(name).join("-");

/**
 * What tells a file from the repository's others: its name beyond the
 * repository's, behind the folders it lies in unless its name repeats them. It
 * depends on this one file alone, so a downloaded version keeps its label.
 */
function labelOf(repo: string, folders: readonly string[], stem: string): string {
  let rest = stem;
  for (const part of nameParts(repo.slice(repo.indexOf("/") + 1))) {
    if (nameParts(rest)[0] !== part) break;
    rest = rest.slice(part.length + 1);
  }
  const telling = folders.filter(
    (folder) => folder.toLowerCase() !== "gguf" && !plain(stem).includes(plain(folder))
  );
  return [...telling, rest].filter(Boolean).join("-");
}

interface WholeModel {
  folders: string[];
  stem: string;
  files: GgufFile[];
}

interface Parts extends Omit<WholeModel, "files"> {
  count: number;
  files: Map<number, GgufFile>;
}

/** Groups split files; a version with a missing part cannot be loaded and is left out. */
function completeModels(files: readonly GgufFile[]): WholeModel[] {
  const groups = new Map<string, Parts>();
  for (const file of files) {
    const stem = stemOf(file.path);
    const part = PART.exec(stem);
    const whole = part ? stem.slice(0, part.index) : stem;
    const count = part ? Number(part[2]) : 1;
    const folders = file.path.split("/").slice(0, -1);
    const key = [...folders, whole, count].join("/");
    const group = groups.get(key) ?? { folders, stem: whole, count, files: new Map() };
    group.files.set(part ? Number(part[1]) : 1, file);
    groups.set(key, group);
  }
  return [...groups.values()]
    .filter((group) => group.files.size === group.count)
    .map(({ folders, stem, files: parts }) => ({
      folders,
      stem,
      files: [...parts].sort(([a], [b]) => a - b).map(([, file]) => file)
    }));
}

/** Full precision of 16 bits is what makers ship projectors in; past it nothing is gained. */
function byProjectorQuality(a: GgufFile, b: GgufFile): number {
  const distance = (file: GgufFile) => {
    const match = QUANT.exec(stemOf(file.path));
    return match ? Math.abs(bitsOf(match) - 16) : 0;
  };
  return distance(a) - distance(b) || a.path.localeCompare(b.path);
}

/**
 * Whether a folder holds one version of the model its parent folder is named
 * after (`Finch-90B/UD-Q4_K_XL`), and not a repository whose name ends like one
 * (`acme/Finch-4B-F16`): its files say which of the two names is the model's.
 */
export function isVersionFolder(parent: string, name: string, files: readonly string[]): boolean {
  if (!QUANT.test(name)) return false;
  const model = plain(name.replace(QUANT, ""));
  const isNamedAfter = (text: string) => files.some((file) => plain(file).startsWith(text));
  return !model || isNamedAfter(plain(parent)) || !isNamedAfter(model);
}

export interface LooseName {
  file: string;
  /** Empty when the file is named after its kind alone (`mmproj-F16.gguf`). */
  name: string;
  /** It lets a model see images. */
  projector: boolean;
}

/** The model a file belongs to, by its own name alone; undefined for helpers. */
export function looseModelName(file: string): LooseName | undefined {
  const role = roleOf(file);
  // An id is cut at its first colon.
  if (role === "draft" || role === "piece" || file.includes(":")) return undefined;
  const bare = stemOf(file).replace(PART, "").replace(QUANT, "");
  const projector = role === "projector";
  const name = projector
    ? bare
        .split(/[-_]/)
        .filter((part) => part.toLowerCase() !== PROJECTOR_NAME)
        .join("-")
    : bare;
  return { file, name, projector };
}

export function readGgufRepository(repo: string, files: readonly GgufFile[]): GgufRepository {
  const gguf = files.filter((file) => /\.gguf$/i.test(file.path));
  const having = (role: Role) => gguf.filter((file) => roleOf(file.path) === role);
  const models = completeModels(having("weights"));
  const versions = models.flatMap(({ folders, stem, files: parts }): GgufVersion[] => {
    const quant = QUANT.exec(stem);
    // Beside versions with a quantization, a file without one is something else.
    if (!quant && models.length > 1) return [];
    return [
      {
        label: labelOf(repo, folders, stem),
        ...(quant ? { quant: quant[1]!.toUpperCase(), bits: bitsOf(quant) } : {}),
        files: parts,
        size: parts.reduce((sum, file) => sum + file.size, 0)
      }
    ];
  });
  return {
    versions: versions.sort((a, b) => a.size - b.size || a.label.localeCompare(b.label)),
    projectors: having("projector").sort(byProjectorQuality),
    drafts: having("draft").sort((a, b) => a.size - b.size)
  };
}

/** How chats name a version: `owner/repo:UD-Q4_K_XL`, the notation llama.cpp and Ollama use. */
export function localModelId(repo: string, label: string): string {
  return label ? `${repo}:${label}` : repo;
}

export function repoOfModelId(modelId: string): string {
  return modelId.split(":", 1)[0]!;
}
