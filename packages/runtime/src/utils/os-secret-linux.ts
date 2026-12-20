import {
  assertAccount,
  assertValue,
  MOKUN_SECRET_SERVICE,
  defaultRunner,
  type OsSecretStore,
  type SecretCommandRunner
} from "./os-secret-core.js";

/**
 * A locked collection (common after an automatic login) makes `secret-tool`
 * wait for the desktop's unlock prompt; a person typing the keyring password
 * needs far longer than a command that answers on its own.
 */
const UNLOCK_PROMPT_TIMEOUT_MS = 120_000; // @provenance design time for a person to answer the OS unlock prompt

/** Linux Secret Service through `secret-tool`; the value is read from stdin. */
export function createSecretServiceStore(
  secretTool: string,
  run: SecretCommandRunner = defaultRunner
): OsSecretStore {
  const attrs = (account: string): string[] => [
    "service",
    MOKUN_SECRET_SERVICE,
    "account",
    account
  ];
  const store: OsSecretStore = {
    kind: "secret-service",
    async get(account) {
      assertAccount(account);
      const result = await run(
        secretTool,
        ["lookup", ...attrs(account)],
        undefined,
        UNLOCK_PROMPT_TIMEOUT_MS
      );
      // `lookup` exits 1 with empty output when nothing matches.
      if (result.code !== 0) {
        if (!result.stdout && !result.stderr.trim()) return undefined;
        throw new Error(`Secret Service read failed (${result.code}): ${result.stderr.trim()}`);
      }
      const value = result.stdout.trim();
      return value || undefined;
    },
    async set(account, value) {
      assertAccount(account);
      assertValue(value);
      const result = await run(
        secretTool,
        ["store", `--label=${MOKUN_SECRET_SERVICE} ${account}`, ...attrs(account)],
        value,
        UNLOCK_PROMPT_TIMEOUT_MS
      );
      if (result.code !== 0) {
        throw new Error(`Secret Service write failed (${result.code}): ${result.stderr.trim()}`);
      }
    },
    async add(account, value) {
      // Secret Service has no create-only verb; check first (the race window
      // is two runtimes minting the very first key in the same instant).
      if ((await store.get(account)) !== undefined) return false;
      await store.set(account, value);
      return true;
    }
  };
  return store;
}
