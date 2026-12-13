/**
 * A readable name for a model id: a local model is often
 * named by its weights file — `/Volumes/…/Qwen3.6-35B-A3B-Q8_0.gguf` — whose
 * path, quantization suffix, shard counter and extension say nothing about
 * which model it is. Those parts are file-name structure (identifiers, no
 * human language), so they are cut; a hosted id (`claude-opus-5-5`) is not a
 * file and stays as it is. The full id stays in the pill's tooltip.
 */

const WEIGHT_FILE = /\.(gguf|ggml|safetensors|bin)$/i;
const SHARD = /-\d{3,5}-of-\d{3,5}$/i;
/** Trailing quantization / precision / packaging tokens of a weights file name. */
const QUANT_TOKEN =
  /[-_.](?:UD-)?(?:I?Q\d(?:_[A-Z0-9]+)*|[BF]F?\d{1,2}|FP\d{1,2}|MXFP\d|\d{1,2}bit|GGUF|MLX|AWQ|GPTQ|EXL2)$/i;

function baseName(id: string): string {
  const slash = Math.max(id.lastIndexOf("/"), id.lastIndexOf("\\"));
  return slash >= 0 ? id.slice(slash + 1) : id;
}

export function modelDisplayName(model: string): string {
  const base = baseName(model.trim());
  if (!WEIGHT_FILE.test(base)) return base || model;
  let name = base.replace(WEIGHT_FILE, "").replace(SHARD, "");
  // Suffixes stack (`-UD-Q4_K_XL`, `-Q8_0`, `-GGUF`): cut until none is left.
  for (let next = name.replace(QUANT_TOKEN, ""); next !== name && next; ) {
    name = next;
    next = name.replace(QUANT_TOKEN, "");
  }
  return name || base;
}
