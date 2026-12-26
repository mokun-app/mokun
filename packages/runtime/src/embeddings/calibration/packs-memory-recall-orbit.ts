/** The invented note-sync CLI workspace (English) of the memory-recall pack (`packs-memory-recall.ts`). Every project, host and number is fictional. */

import { m, q, type PackWorkspace } from "./packs-memory-recall-types.js";

export const ORBIT: PackWorkspace = {
  hash: "ws-orbit",
  memories: [
    // Version pairs: a stale memory and the newer one that replaces it.
    m(
      "sync-transport-old",
      "decision",
      0.5,
      260,
      "Sync uses plain HTTP polling every 30 seconds against the relay.",
      "sync relay polling"
    ),
    m(
      "sync-transport",
      "decision",
      0.9,
      14,
      "Sync uses a WebSocket connection to the relay; polling was removed after the 2.0 rewrite.",
      "sync relay websocket"
    ),
    m(
      "lockfile-old",
      "convention",
      0.5,
      300,
      "Dependencies are pinned with a yarn.lock file committed to the repo.",
      "deps lockfile yarn"
    ),
    m(
      "lockfile",
      "convention",
      0.9,
      20,
      "Dependencies are pinned with pnpm-lock.yaml; yarn.lock files must not be committed.",
      "deps lockfile pnpm"
    ),
    m(
      "test-runner-old",
      "convention",
      0.5,
      280,
      "Unit tests run with mocha and chai, started by npm test.",
      "testing mocha"
    ),
    m(
      "test-runner",
      "convention",
      0.9,
      25,
      "Unit tests run with vitest; run npx vitest run for the whole suite, mocha is gone.",
      "testing vitest"
    ),
    // Old facts that fresher memories only partly overlap with.
    m(
      "conflict-rule",
      "decision",
      0.7,
      210,
      "When two devices edit the same note, the later edit wins unless both touch the same paragraph; then a conflict file with a .conflict suffix is written.",
      "conflict merge notes"
    ),
    m(
      "note-template",
      "convention",
      0.9,
      3,
      "Editors must keep the note template header intact when editing release notes.",
      "templates editing"
    ),
    m(
      "crypto-choice",
      "decision",
      0.6,
      330,
      "Notes are encrypted with XChaCha20-Poly1305 using a key derived from the passphrase through argon2id.",
      "encryption argon2 crypto"
    ),
    m(
      "tls-ciphers",
      "fact",
      0.9,
      2,
      "Release notes list the cipher suites that the TLS proxy accepts.",
      "release tls"
    ),
    m(
      "data-dir",
      "project-structure",
      0.6,
      180,
      "Local state lives in ~/.local/share/orbit; the sqlite database is state.db and attachments sit in blobs/.",
      "paths sqlite"
    ),
    m(
      "ci-cache",
      "fact",
      0.9,
      4,
      "The CI cache stores the database fixtures under .cache/fixtures; clear it when schemas change.",
      "ci database"
    ),
    m(
      "rate-limit",
      "fact",
      0.7,
      150,
      "The relay accepts at most 60 requests per minute per device and answers 429 with a Retry-After header.",
      "relay limits"
    ),
    m(
      "relay-deploys",
      "context",
      0.9,
      6,
      "Relay deployments are announced in the team channel one day before the request freeze.",
      "relay deploy"
    ),
    m(
      "config-format",
      "convention",
      0.6,
      400,
      "Configuration is TOML in orbit.toml; environment variables with the ORBIT_ prefix override single keys.",
      "config toml"
    ),
    m(
      "commit-format",
      "convention",
      0.9,
      8,
      "Format the commit message as an imperative summary; configuration changes get the config: prefix.",
      "git commit config"
    ),
    // Plain lookups.
    m(
      "logging",
      "convention",
      0.8,
      40,
      "Use the pino logger; never call console.log in src, the lint rule no-console fails the build.",
      "logging pino lint"
    ),
    m(
      "release-process",
      "decision",
      0.9,
      35,
      "Releases are cut from main by tagging vX.Y.Z; the tag triggers the publish workflow which pushes to npm.",
      "release npm"
    ),
    m(
      "error-handling",
      "convention",
      0.8,
      60,
      "Errors crossing the sync boundary are wrapped in SyncError with a stable code field; never throw bare strings.",
      "errors sync"
    ),
    m(
      "attachments",
      "fact",
      0.7,
      90,
      "Attachments over 25 MB are rejected by the relay; the client splits nothing and shows an error instead.",
      "attachments relay"
    ),
    m(
      "node-version",
      "fact",
      1.0,
      5,
      "The project targets Node 22; do not use APIs newer than that.",
      "node runtime"
    ),
    m(
      "code-style",
      "preference",
      1.0,
      50,
      "Prefer small pure functions and early returns; no classes unless state needs a lifecycle.",
      "style"
    ),
    m(
      "cli-commands",
      "project-structure",
      0.7,
      120,
      "CLI commands live in src/commands, one file per command, registered in src/commands/index.ts.",
      "cli layout"
    ),
    m(
      "backup",
      "decision",
      0.8,
      75,
      "Nightly backups of the relay database go to the object store bucket orbit-backups and are kept for 14 days.",
      "backup relay"
    )
  ],
  queries: [
    q("how does orbit sync talk to the relay", ["sync-transport"], "pair"),
    q("which lockfile do we commit", ["lockfile"], "pair"),
    q("how do I run the unit tests", ["test-runner"], "pair", true),
    q("what happens when two devices edit the same note", ["conflict-rule"], "stale"),
    q("which cipher encrypts the notes", ["crypto-choice"], "stale"),
    q("where is the local database stored", ["data-dir"], "stale"),
    q("what is the request limit of the relay", ["rate-limit"], "stale", true),
    q("what format is the config file", ["config-format"], "stale", true),
    q("which logger should I use", ["logging"], "plain"),
    q("how do we publish a release to npm", ["release-process"], "plain"),
    q("how should errors be thrown in the sync code", ["error-handling"], "plain"),
    q("what is the maximum attachment size", ["attachments"], "plain"),
    q("which node version do we target", ["node-version"], "plain"),
    q("what code style do you prefer", ["code-style"], "plain"),
    q("where do the cli commands live", ["cli-commands"], "plain", true),
    q("how long are relay backups kept", ["backup"], "plain", true)
  ]
};
