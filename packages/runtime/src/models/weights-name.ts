/**
 * The published name of a set of open weights behind the many names one
 * download goes by: a repo (`org/Model-9B-GGUF`), a file
 * (`Model-9B-UD-Q4_K_M-00001-of-00002.gguf`), an LM Studio key
 * (`model-9b@q4_k_m`) or an Ollama tag (`model:9b-q4_K_M`). Only packaging is
 * removed (container, shard, quantization); a fine-tune keeps its own name,
 * because it is a different model.
 */

const SHARD = /-\d{5}-of-\d{5}$/i;

/** Packaging at the end of a name: quantization, precision, container. */
const PACKAGING =
  /[-_.](?:ud[-_.])?(?:i?q\d+(?:_[a-z0-9]{1,8}){0,4}|b?fp?(?:4|8|16|32)|(?:mx|nv)fp\d|int[48]|\d+bit|gguf|mlx|awq|gptq|exl[23]|i\d-gguf|imatrix|latest)$/i;

/** `org/repo` of a Hub id or of a file path below one; undefined for a bare name. */
export function hubRepoOf(id: string): string | undefined {
  const [owner, named, ...rest] = id.trim().split("/");
  // A version behind the repo (`org/repo:Q4_K_M`) names a file of it.
  const repo = named?.split(":")[0];
  if (!owner || !repo || /^[.~]|:$/.test(owner)) return undefined;
  if (rest.length > 0 && !/\.gguf$/i.test(id)) return undefined;
  return `${owner}/${repo}`;
}

/** Lower-case weights name without its packaging. */
export function weightsNameOf(id: string): string {
  const [unquantized = ""] = id.trim().split("@");
  const segments = unquantized.split(/[/\\]/).filter(Boolean);
  let name = (segments.at(-1) ?? "").replace(/\.gguf$/i, "").replace(SHARD, "");
  name = name.replace(":", "-");
  for (let shorter = name.replace(PACKAGING, ""); shorter && shorter !== name;) {
    name = shorter;
    shorter = name.replace(PACKAGING, "");
  }
  return name.toLowerCase();
}
