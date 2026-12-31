# Providers

Settings → **Providers**. Mokun supports 28 provider types:

| Provider             | Type  | Notes                                                                                                                      |
| -------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| Mokun                | Local | Runs models itself with the bundled llama.cpp, no other app needed. See Local models                                       |
| LM Studio            | Local | OpenAI-compatible at `localhost:1234`                                                                                      |
| Ollama               | Local | `localhost:11434` by default                                                                                               |
| llama.cpp            | Local | `llama-server`; `127.0.0.1:8080/v1` unless you set an address. A running one is also found on `:9931`, its current default |
| OpenAI               | Cloud | API key required                                                                                                           |
| Azure OpenAI         | Cloud | Endpoint + API key + deployment names                                                                                      |
| Anthropic            | Cloud | API key + optional base URL override                                                                                       |
| OpenRouter           | Cloud | API key required                                                                                                           |
| Google Gemini        | Cloud | API key required                                                                                                           |
| DeepSeek             | Cloud | API key required                                                                                                           |
| Mistral              | Cloud | API key required                                                                                                           |
| xAI (Grok)           | Cloud | API key required                                                                                                           |
| Groq                 | Cloud | API key required                                                                                                           |
| Together AI          | Cloud | API key required                                                                                                           |
| Fireworks AI         | Cloud | API key required                                                                                                           |
| Eden AI              | Cloud | API key; one key for many labs (`provider/model` ids), global or EU                                                        |
| Cerebras             | Cloud | API key; very fast open-weight inference                                                                                   |
| SambaNova            | Cloud | API key; fast open-weight inference                                                                                        |
| DeepInfra            | Cloud | API key; low-cost open-weight hosting                                                                                      |
| Novita AI            | Cloud | API key; low-cost open-weight hosting                                                                                      |
| Nebius               | Cloud | API key; Nebius Token Factory                                                                                              |
| Moonshot AI          | Cloud | API key; Kimi models, international or China endpoint                                                                      |
| Z.AI                 | Cloud | API key; GLM models, international, coding plan or China (BigModel)                                                        |
| Alibaba Model Studio | Cloud | API key; Qwen via DashScope, Singapore, Beijing or Virginia                                                                |
| MiniMax              | Cloud | API key; international or China endpoint                                                                                   |
| OpenCode Go          | Cloud | API key; open-weight coding models on the OpenCode Go plan                                                                 |
| ChatGPT              | Cloud | Sign in with your ChatGPT plan; no API key                                                                                 |
| Custom               | Any   | OpenAI-compatible endpoint + optional API key; add as many as you need                                                     |

API keys are stored in the macOS Keychain — never written to disk in plaintext. The local providers (LM Studio, Ollama, llama.cpp) take an optional key too, for `llama-server --api-key`, LM Studio authentication or a reverse proxy: it is kept as `providerApiKey:<id>`, sent as `Authorization: Bearer` on every request and on the model fetch and server detection to that provider's own loopback address, and omitted while the field is empty.

Eden AI through OpenCode Go are catalog providers (ChatGPT signs in instead of taking a key): one runtime row each (`ProviderMeta.keyedCredentials`), the key stored as `providerApiKey:<id>`, an optional base URL with the provider's official endpoints (region, plan) one click away. Their dialects come from the existing wire owners: Moonshot, Z.AI and MiniMax get the native `thinking` fields, Alibaba the DashScope `enable_thinking` dialect, Eden AI, DeepInfra, Novita and Nebius the multi-lab aggregator policy, Cerebras and SambaNova the strict Chat Completions policy. Cerebras, DeepInfra and Moonshot receive the per-chat `prompt_cache_key`; the others cache automatically.

**Model facts (context window, vision, reasoning, prices).** Mokun reads them from the server first: the loaded window of a local stack, then the provider's own model listing (Anthropic `max_input_tokens`, Gemini `inputTokenLimit`, `context_length`-style fields on OpenAI-compatible `/models`). A hosted model the listing does not describe is looked up on [models.dev](https://models.dev). A model on your own computer is recognised there by its name, whatever its file or quantization is called; one models.dev does not list is looked up on Hugging Face, and a fine-tune takes over what is known about the model it was made from. An Azure deployment name identifies no model, so write `deployment=model` in the Deployments field (`my-coder=gpt-5.4`); without it Mokun learns the model from the first answer's `model` field (Chat Completions) and plans the first turn with the conservative default window.

**Per-model limits.** A checked model in Providers has a limits button (sliders icon): context window, max output and "same model as" (the catalog model a custom name stands for). They win over every catalog, except that a smaller window the server actually loaded still caps the context. Empty fields mean automatic. The models.dev data ships as a snapshot (`npm run models-dev:snapshot`), so an offline start still knows hosted models.

**OpenRouter.** "Provider order" pins the upstream hosts (`anthropic, google-vertex`): requests go only to them, in that order, without fallback. Mokun sends a per-chat `session_id` so turns stay on the host with the warm cache, and Claude models get Anthropic prompt caching (`cache_control`) and OpenRouter's `reasoning` object for thinking (the chat's thinking level as `effort`, `none` where Claude can turn thinking off, else the lowest effort). Other hosts get the per-chat cache key where they route on one: OpenAI and Azure `prompt_cache_key` (OpenAI with 24 h retention), Mistral and Together `prompt_cache_key`, xAI `x-grok-conv-id`, Fireworks `x-session-affinity`.

**Anthropic.** On Anthropic's own API (no base URL override) Mokun stores each larger chat image once as a file in the workspace of your API key and refers to it afterwards, instead of sending every image again with each request. The files expire after 30 days and are deleted with the chat; a chat deleted while another provider is selected is cleaned up the next time Anthropic is used. Anyone with a key to that workspace can use these files in requests, and Anthropic's zero-data-retention terms do not cover them. An image that cannot be stored travels inside the request. While a run waits, on a question, a long command or one long answer, Mokun refreshes Anthropic's five-minute prompt cache for up to an hour; each refresh is billed as a cache read and counted in the chat's usage.

**How long an answer may be.** A hosted model may write up to its own output limit, at most 128,000 tokens per answer. OpenRouter and models on your own computer or network keep a smaller budget; "max output" in the per-model limits overrides it.

The main model is chosen only in the composer model picker. It also reads attached images, writes memories, and the document reranker is the bundled Qwen3-Reranker. Sub-agents run on the chat's model.

### Local models

Settings → Providers → **Mokun**. Mokun downloads models from Hugging Face and runs them on this computer, powered by llama.cpp.

- **Start.** Mokun suggests a model that suits the computer; the welcome steps offer the same one. **Why this one?** shows its strength in public tests, its speed, and the space it takes on the drive and in memory.
- **Find models** searches Hugging Face, or takes a pasted link. **Fits …** hides what needs more memory than this computer can give. Pick a version to see its size and how long a conversation can get; a version that is too large can still be downloaded.
- **The list** shows every model with a switch for the composer's model menu. The menu of a model holds **Customize…**, **Show in Finder** and **Delete…**.
- **Use.** Pick the model in the composer. It loads with your first message and leaves the memory after 30 minutes without use, or at once with **Unload**. One model is loaded at a time.
- **Quick start.** Mokun keeps what a model has already read on the drive: its own instructions and the last open conversation. After a restart the first answer then comes in seconds. Incognito chats are left out, and deleting a chat deletes its share. **Folders and engine** shows the size and a **Delete** button.
- **Folders and engine.** New models go to the standard folder `~/.mokun/local-models` or to one you choose, also on another drive. Add as many folders as you like: a GGUF file you put there appears under Models. The models of LM Studio and the Hugging Face tools can be listed too; their files stay where they are. Under **Engine** you can choose another `llama-server` program.
- **Customize…** sets the conversation length with the memory it takes, and under **Expert settings** the rest. **Back to automatic** undoes all of it.
- **It does not start?** The page says why in plain words; **Show log** has the engine's own last lines.

A model with a lock needs the agreement of its publisher first. **Find models** shows the two steps: **Sign in** opens Hugging Face in your browser, and **Open page** leads to the model's page, where you agree to the terms. Your name and email address then go to the publisher. Some publishers approve by hand, which can take a few days; Mokun checks again whenever you come back. All other models need no account. **Folders and engine** shows who is signed in, with a **Sign out** button that deletes the sign-in from this computer.
