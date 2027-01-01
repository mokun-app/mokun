import path from "node:path";

const SECRET_KEY_RE =
  /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|passwd|secret|authorization|cookie|private[_-]?key)/i;
const PRIVATE_KEY_BLOCK_RE =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g;
const SECRET_TEXT_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\b(?:sk|xox[baprs])-[-A-Za-z0-9_]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b[spr]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\b(?:glpat-|npm_|hf_)[A-Za-z0-9_-]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  /\bA(?:KIA|SIA)[0-9A-Z]{16}\b/g,
  PRIVATE_KEY_BLOCK_RE,
  /\bhttps?:\/\/[^\s/@:]+:[^\s/@]+@/gi
];

const PRIVATE_KEY_END_RE = /^-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;
/** Longest `-----END … PRIVATE KEY-----` line. @provenance derived */
const PRIVATE_KEY_END_MAX = 33;

/**
 * Where a private-key block can still end: a BEGIN header without an END after
 * it rescans to the end of the text, so text from the last END on is set aside.
 */
function privateKeyScanLimit(text: string): number {
  for (
    let at = text.lastIndexOf("-----END ");
    at >= 0;
    at = text.lastIndexOf("-----END ", at - 1)
  ) {
    const end = PRIVATE_KEY_END_RE.exec(text.slice(at, at + PRIVATE_KEY_END_MAX));
    if (end) return at + end[0].length;
    if (at === 0) break;
  }
  return 0;
}

/** The part of `text` a pattern of `SECRET_TEXT_PATTERNS` can match in, and the rest. */
function scanSplit(pattern: RegExp, text: string): [scanned: string, rest: string] {
  if (pattern !== PRIVATE_KEY_BLOCK_RE) return [text, ""];
  const limit = privateKeyScanLimit(text);
  return [text.slice(0, limit), text.slice(limit)];
}

/**
 * `password=…`, `"api_key": "…"`, `Token: …` inside free text (tool output,
 * JSON blobs, shell lines): group 1 is the key and separator, group 2 the value.
 * Variable references (`$X`, `${X}`, `<placeholder>`) are not values.
 */
const KEY_VALUE_TEXT_RE =
  /((?:api[_-]?key|access[_-]?key|(?:access|refresh|auth|id)[_-]?token|client[_-]?secret|secret|password|passwd|token|private[_-]?key)\\?["']?\s*[:=]\s*\\?["']?)(?![<$%{(])([^\s"'\\,;}&]{8,})/gi;

/**
 * `API_TOKEN=…` in a command, an env file or a Dockerfile: group 1 is the name, which stays so the
 * line can still be read and used, group 2 the value. A plain variable reference and an
 * already replaced value are not values.
 */
const ENV_ASSIGNMENT_RE =
  /\b([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*=\s*["']?)(?!["']?(?:\$[A-Z_][A-Z0-9_]*|\$\{[A-Z_][A-Z0-9_]*\}|<SECRET(?:_\d+)?>)["']?(?:\s|$))(\S+?)(?=["']?(?:\s|$))/g;

/** Every secret in free text, by the patterns above, replaced with what `replace` returns for it. */
function replaceSecrets(input: string, replace: (secret: string) => string): string {
  let output = input;
  for (const pattern of SECRET_TEXT_PATTERNS) {
    const [scanned, rest] = scanSplit(pattern, output);
    output = scanned.replace(pattern, (match) => replace(match)) + rest;
  }
  output = output.replace(ENV_ASSIGNMENT_RE, (_match, prefix: string, value: string) => {
    return `${prefix}${replace(value)}`;
  });
  output = output.replace(KEY_VALUE_TEXT_RE, (_match, prefix: string, value: string) => {
    return `${prefix}${replace(value)}`;
  });
  output = output.replace(/\b([?&](?:token|key|secret|password)=)[^&#\s]+/gi, (match, prefix) => {
    return `${prefix}${replace(match.slice(String(prefix).length))}`;
  });
  return output;
}

/** Stands in for every secret `redactSecretText` removes. */
export const REDACTED_SECRET = "<SECRET>";

/**
 * Free text with its secrets replaced by one fixed placeholder. Unlike the
 * numbered handles of `ReplayRedactor`, the result depends on the text alone,
 * so text that is stored and compared again (a search index) stays stable.
 */
export function redactSecretText(text: string): string {
  return replaceSecrets(text, () => REDACTED_SECRET);
}

const CREDENTIAL_DIRECTORIES = new Set([".ssh", ".gnupg", ".aws", ".kube"]);

/** Dotenv files: every name that starts with this (`.env`, `.env.local`, `.envrc`). */
export const CREDENTIAL_DOTENV_NAME = ".env";
/** Files whose whole content is a credential, by exact name (lower case). */
export const CREDENTIAL_FILE_NAMES: readonly string[] = [
  ".netrc",
  ".pgpass",
  ".git-credentials",
  "credentials",
  "credentials.json",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519"
];
/** Key and certificate stores, by extension (lower case, with the dot). */
export const CREDENTIAL_EXTENSIONS: readonly string[] = [".pem", ".p12", ".pfx", ".keystore"];
/** A credential-named file ending in one of these holds placeholders, not secrets. */
export const CREDENTIAL_TEMPLATE_SUFFIXES: readonly string[] = [
  "example",
  "sample",
  "template",
  "dist",
  "defaults"
];

const CREDENTIAL_NAME_SET = new Set(CREDENTIAL_FILE_NAMES);
const CREDENTIAL_EXTENSION_SET = new Set(CREDENTIAL_EXTENSIONS);

/** The file name alone (lower case) is a credential file's: no directory is looked at. */
export function isCredentialFileName(basename: string): boolean {
  const name = basename.toLowerCase();
  return (
    name.startsWith(CREDENTIAL_DOTENV_NAME) ||
    CREDENTIAL_NAME_SET.has(name) ||
    CREDENTIAL_EXTENSION_SET.has(path.extname(name))
  );
}

/** A template (`.env.example`): a credential file's name plus a placeholder suffix. */
export function isCredentialTemplateName(basename: string): boolean {
  const name = basename.toLowerCase();
  const suffix = CREDENTIAL_TEMPLATE_SUFFIXES.find((candidate) => name.endsWith(`.${candidate}`));
  return suffix !== undefined && isCredentialFileName(name.slice(0, -(suffix.length + 1)));
}

/** Some folder on `filePath` is a key store (`.ssh`, `.aws`, …); the file name is not looked at. */
export function isInCredentialDirectory(filePath: string): boolean {
  return path
    .normalize(filePath)
    .split(/[\\/]+/)
    .slice(0, -1)
    .some((part) => CREDENTIAL_DIRECTORIES.has(part.toLowerCase()));
}

/**
 * A file whose whole content is credentials: dotenv files, private keys and
 * certificates, or anything under a key store directory.
 */
export function isCredentialFilePath(filePath: string): boolean {
  const parts = path
    .normalize(filePath)
    .split(/[\\/]+/)
    .map((part) => part.toLowerCase());
  return (
    parts.some((part) => CREDENTIAL_DIRECTORIES.has(part)) ||
    isCredentialFileName(parts[parts.length - 1] ?? "")
  );
}

export class ReplayRedactor {
  private readonly handles = new Map<string, string>();
  private nextHandle = 1;

  redact<T>(value: T): T {
    return this.walk(value) as T;
  }

  attachmentRef(input: {
    id?: string;
    name?: string;
    path?: string;
    mediaType?: string;
    size?: number;
  }): { id?: string; name?: string; mediaType?: string; size?: number } {
    return {
      ...(input.id ? { id: this.redactText(input.id) } : {}),
      ...(input.name || input.path
        ? { name: path.basename(input.name ?? input.path ?? "attachment") }
        : {}),
      ...(input.mediaType ? { mediaType: input.mediaType } : {}),
      ...(typeof input.size === "number" ? { size: input.size } : {})
    };
  }

  /**
   * `secret` marks a value under a secret-looking key: its strings are replaced,
   * its structure and non-string scalars stay, so a rewritten transcript keeps
   * the shape the provider saw.
   */
  private walk(value: unknown, secret = false): unknown {
    if (typeof value === "string") {
      // Persistence already stores secrets as "". A handle here would restore as a fake key.
      if (!secret) return this.redactText(value);
      return value === "" ? value : this.handle(value);
    }
    if (Array.isArray(value)) return value.map((item) => this.walk(item, secret));
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([entryKey, entryValue]) => [
          entryKey,
          this.walk(entryValue, secret || SECRET_KEY_RE.test(entryKey))
        ])
      );
    }
    return value;
  }

  private redactText(input: string): string {
    return replaceSecrets(input, (secret) => this.handle(secret));
  }

  private handle(secret: string): string {
    const existing = this.handles.get(secret);
    if (existing) return existing;
    const handle = `<SECRET_${this.nextHandle++}>`;
    this.handles.set(secret, handle);
    return handle;
  }
}

const SESSION_TRANSCRIPT_REDACTOR = new ReplayRedactor();

/** Redact secrets from session transcripts before disk persistence or sync egress. */
export function redactSessionTranscript<T>(value: T): T {
  return SESSION_TRANSCRIPT_REDACTOR.redact(value);
}

/**
 * Where a value carries a secret, by the same rules `ReplayRedactor` redacts
 * with — the detection half of this owner, for flows that must ask before a
 * secret leaves (setup-bundle export) instead of silently rewriting it.
 * Returns JSON-pointer-ish paths to the secret strings (`env.API_KEY`,
 * `[2].headers.Authorization`, `cookies[0].value`); `""` is the value itself.
 */
export function findSecretPaths(value: unknown): string[] {
  const out: string[] = [];
  const visit = (node: unknown, at: string, secret: boolean): void => {
    if (typeof node === "string") {
      if (secret ? node !== "" : textHasSecret(node)) out.push(at);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${at}[${index}]`, secret));
      return;
    }
    if (node && typeof node === "object") {
      for (const [entryKey, entryValue] of Object.entries(node as Record<string, unknown>)) {
        visit(
          entryValue,
          at ? `${at}.${entryKey}` : entryKey,
          secret || SECRET_KEY_RE.test(entryKey)
        );
      }
    }
  };
  visit(value, "", false);
  return out;
}

/** True when free text holds a secret `replaceSecrets` would replace. */
export function textHasSecret(text: string): boolean {
  let found = false;
  replaceSecrets(text, (secret) => {
    found = true;
    return secret;
  });
  return found;
}

/**
 * A config entry NAME (an env var, an HTTP header) that holds a credential.
 * Broader than `SECRET_KEY_RE` on purpose: in a server's env/headers a bare
 * `GITHUB_TOKEN` or `X-Api-Key` is a credential, while the trace-wide rule must
 * not redact `maxTokens`-style fields.
 */
export function isCredentialEntryName(name: string): boolean {
  if (SECRET_KEY_RE.test(name)) return true;
  return /(?:^|[^a-z])(?:token|key|secret|pass(?:word)?|pat|auth|credentials?|cookie|session)(?:$|[^a-z])/i.test(
    name.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
  );
}
