/**
 * Supported in-band dialects.
 *
 * Harmony (gpt-oss) is deliberately absent: llama.cpp / LM Studio render
 * assistant message content verbatim *inside* the harmony envelope their chat
 * template builds, so emitting harmony control tokens as content would nest
 * them and corrupt the conversation. gpt-oss therefore maps to `xml`, which
 * collides with no template.
 */
export type Dialect = "hermes" | "glm" | "xml" | "qwen_xml";
