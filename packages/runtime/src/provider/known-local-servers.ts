/**
 * The model servers Mokun knows how to find on this machine, as data for
 * `local-server-discovery.ts`: where each one listens by default and what its
 * own answer calls it.
 */

export interface KnownLocalServer {
  kind: string;
  name: string;
  baseUrl: string;
  /** Further addresses this server is looked for at. */
  alsoAt?: readonly string[];
  always?: true;
  /**
   * `port`: whatever answers at the address without naming itself is this
   * server. `evidence`: only an answer that says so is.
   */
  identify: "port" | "evidence";
  /** `owned_by` values (lower case) the server's own listing carries, on any port. */
  ownedBy?: readonly string[];
  /** The server answers llama.cpp's native `/props`. */
  props?: true;
  /** Catalog provider that serves this URL: its configured address and key are what the row probes. */
  provider?: { id: string };
}

/**
 * llamafile, MLX-LM and LocalAI also default to :8080 but answer nothing that
 * tells them from each other, so they surface as the generic row of that port.
 */
export const KNOWN_LOCAL_SERVERS: readonly KnownLocalServer[] = [
  {
    kind: "lmstudio",
    name: "LM Studio",
    baseUrl: "http://localhost:1234/v1",
    always: true,
    identify: "port",
    provider: { id: "lmstudio" }
  },
  {
    kind: "ollama",
    name: "Ollama",
    baseUrl: "http://localhost:11434/v1",
    always: true,
    identify: "port",
    provider: { id: "ollama" }
  },
  {
    kind: "splash",
    name: "Splash",
    baseUrl: "http://127.0.0.1:8000/v1",
    alsoAt: ["http://127.0.0.1:1235/v1"],
    identify: "evidence",
    ownedBy: ["splash"]
  },
  {
    // llama-server listens on :9931 unless told otherwise, older builds on
    // :8080. The catalog provider keeps :8080: a connection saved without an
    // address means that one.
    kind: "llamacpp",
    name: "llama.cpp",
    baseUrl: "http://127.0.0.1:8080/v1",
    alsoAt: ["http://127.0.0.1:9931/v1"],
    identify: "evidence",
    ownedBy: ["llamacpp"],
    props: true,
    provider: { id: "llamacpp" }
  },
  {
    kind: "vllm",
    name: "vLLM",
    baseUrl: "http://127.0.0.1:8000/v1",
    identify: "evidence",
    ownedBy: ["vllm"]
  },
  {
    kind: "basalt",
    name: "Basalt",
    baseUrl: "http://127.0.0.1:8080/v1",
    identify: "evidence",
    ownedBy: ["basalt"]
  },
  {
    kind: "ninfer",
    name: "NInfer",
    baseUrl: "http://127.0.0.1:8080/v1",
    identify: "evidence",
    ownedBy: ["ninfer"]
  },
  { kind: "jan", name: "Jan", baseUrl: "http://127.0.0.1:1337/v1", identify: "port" },
  { kind: "koboldcpp", name: "KoboldCpp", baseUrl: "http://127.0.0.1:5001/v1", identify: "port" },
  {
    kind: "text-generation-webui",
    name: "text-generation-webui",
    baseUrl: "http://127.0.0.1:5000/v1",
    identify: "port"
  },
  { kind: "gpt4all", name: "GPT4All", baseUrl: "http://127.0.0.1:4891/v1", identify: "port" }
];
