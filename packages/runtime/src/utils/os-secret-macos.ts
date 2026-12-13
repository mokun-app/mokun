import {
  assertAccount,
  assertValue,
  MOKUN_SECRET_SERVICE,
  defaultRunner,
  type OsSecretStore,
  type SecretCommandRunner
} from "./os-secret-core.js";

export const MACOS_SECURITY = "/usr/bin/security";
/** `errSecItemNotFound` / `errSecDuplicateItem` as `security` exit codes. */
// @provenance external
const MACOS_NOT_FOUND_EXIT = 44;
// @provenance external
const MACOS_DUPLICATE_EXIT = 45;

/** macOS login Keychain through `/usr/bin/security`; values ride stdin (`-i`), never argv. */
export function createMacosKeychainStore(
  run: SecretCommandRunner = defaultRunner,
  service: string = MOKUN_SECRET_SERVICE
): OsSecretStore {
  const write = async (account: string, value: string, update: boolean): Promise<number> => {
    assertAccount(account);
    assertValue(value);
    const flags = update ? "-U " : "";
    const result = await run(
      MACOS_SECURITY,
      ["-i"],
      `add-generic-password ${flags}-s ${service} -a ${account} -w ${value}\n`
    );
    // `security -i` reports the failing command on stderr; its exit code is
    // the last command's status.
    if (/add-generic-password: returned -25299/.test(result.stderr)) return MACOS_DUPLICATE_EXIT;
    return result.code;
  };
  return {
    kind: "macos-keychain",
    async get(account) {
      assertAccount(account);
      const result = await run(MACOS_SECURITY, [
        "find-generic-password",
        "-s",
        service,
        "-a",
        account,
        "-w"
      ]);
      if (result.code === MACOS_NOT_FOUND_EXIT) return undefined;
      if (result.code !== 0) {
        throw new Error(`Keychain read failed (${result.code}): ${result.stderr.trim()}`);
      }
      const value = result.stdout.trim();
      return value || undefined;
    },
    async set(account, value) {
      const code = await write(account, value, true);
      if (code !== 0) throw new Error(`Keychain write failed (${code})`);
    },
    async add(account, value) {
      const code = await write(account, value, false);
      if (code === MACOS_DUPLICATE_EXIT) return false;
      if (code !== 0) throw new Error(`Keychain write failed (${code})`);
      return true;
    }
  };
}
