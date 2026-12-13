/**
 * Downloads the bundled reranker (Qwen3-Reranker-0.6B, ONNX q4) into a cache
 * dir using transformers.js, so bundle-runtime.sh can stage it into the .app.
 * Run by the bundler; not used at app runtime. Pin: scripts/reranker-model-pin.json.
 */
import { AutoModelForCausalLM, AutoTokenizer, env } from "@huggingface/transformers";

env.allowRemoteModels = true;
env.cacheDir = process.env.MOKUN_RERANKER_CACHE || ".cache/reranker-model";

const repo = process.env.MOKUN_RERANKER_REPO || "onnx-community/Qwen3-Reranker-0.6B-ONNX";
const dtype = process.env.MOKUN_RERANKER_DTYPE || "q4";
const revision = process.env.MOKUN_RERANKER_REVISION || "main";

console.log(`  fetching ${repo}@${revision} (dtype=${dtype}) → ${env.cacheDir}`);
const tokenizer = await AutoTokenizer.from_pretrained(repo, { revision });
const model = await AutoModelForCausalLM.from_pretrained(repo, { dtype, revision, device: "cpu" });
// One real forward pass so every required file is present and loadable.
await model(tokenizer("warmup"));
await model.dispose();
console.log("  reranker model download complete");
