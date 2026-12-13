/**
 * Variables that belong to the host's own Node process: its IPC channel (a
 * GUI-launched runtime inherits descriptors that make `child_process` spawn
 * fail with EBADF in a child) and its bytecode cache (a user's node must not
 * write into it). Every spawn of a user, model, hook or MCP process drops them
 * through `stripHostOnlyEnv` — `buildUserToolEnv`, project hooks and the MCP
 * env builder all go through it, so no call site has to remember the list.
 *
 * The same module owns `isCredentialEnvKey`, the one shape rule for credential
 * variables that must not reach a child process.
 */
export const HOST_ONLY_ENV_KEYS: readonly string[] = [
  "NODE_CHANNEL_FD",
  "NODE_CHANNEL_SERIALIZATION_MODE",
  "NODE_COMPILE_CACHE"
];

/** `env` without the host-only keys (a copy; the input is untouched). */
export function stripHostOnlyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const copy = { ...env };
  for (const key of HOST_ONLY_ENV_KEYS) delete copy[key];
  return copy;
}

/** Credential material with a fixed name that no shape rule would catch. */
const CREDENTIAL_ENV_KEYS = new Set([
  "ANTHROPIC_AUTH_TOKEN",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SESSION_TOKEN"
]);

/**
 * Credential-shaped env keys that must never reach a child process: the
 * product's own IPC / identity / OAuth material (`MOKUN_*`, `OAUTH_*`) and the
 * host's provider and cloud secrets (`*_API_KEY`, `*_KEY` such as
 * `AZURE_OPENAI_KEY`, `*_SECRET`, AWS session material) — generated project
 * code and third-party servers have no business reading the agent's LLM
 * credentials. Shape-based and language-free.
 *
 * Deliberately NOT matched: generic `*_TOKEN` and `*_PASSWORD`. Git/GitHub,
 * package-registry and deploy-CLI tokens (`GH_TOKEN`, `NPM_TOKEN`,
 * `VERCEL_TOKEN`) and database passwords are what `git push`, `npm publish`,
 * deploy and `docker compose` workflows read from the user's shell, so
 * stripping them would break legitimate work. A public key, an auth socket
 * (`SSH_AUTH_SOCK`) and `*_PUBLIC_KEY` are not secrets either.
 */
export function isCredentialEnvKey(key: string): boolean {
  if (CREDENTIAL_ENV_KEYS.has(key)) return true;
  if (/^MOKUN_.*(KEY|TOKEN|SECRET|PASSWORD)/.test(key)) return true;
  if (/^OAUTH_.*(TOKEN|SECRET)/.test(key)) return true;
  if (/_PUBLIC_KEY$/.test(key)) return false;
  return /_(?:KEY|SECRET)$/.test(key);
}
