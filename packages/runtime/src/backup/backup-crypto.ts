/**
 * Password protection for a backup archive: scrypt derives the key, AES-256-GCM
 * seals the archive in fixed chunks (so a large archive streams), and the
 * header travels as additional data of every chunk. Nothing here is
 * home-made crypto — it composes `node:crypto` primitives in the usual STREAM
 * shape: a per-chunk nonce (random prefix + counter) and a last-chunk flag in
 * the additional data, so reordering, dropping or truncating chunks fails
 * authentication.
 *
 * File layout: MAGIC(8) version(1) log2N(1) r(1) p(1) salt(16) noncePrefix(4)
 * chunkSize(4, big endian), then per chunk ciphertext + 16-byte tag.
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt as scryptCallback,
  type BinaryLike
} from "node:crypto";
import { open, rename, rm, type FileHandle } from "node:fs/promises";
import { promisify } from "node:util";

import { noteSuppressedError } from "../utils/unknown-error.js";

const scrypt = promisify(scryptCallback) as (
  password: BinaryLike,
  salt: BinaryLike,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>;

const MAGIC = Buffer.from("MOKUNENC", "ascii");
const FORMAT_VERSION = 1;
/** @provenance contract — the header layout above. */
const HEADER_BYTES = 36;
/** @provenance external — AES-GCM's full-length authentication tag. */
const TAG_BYTES = 16;
/** @provenance external — NIST SP 800-132's minimum salt length. */
const SALT_BYTES = 16;
/** @provenance contract — the header layout above; the counter fills the other 8 nonce bytes. */
const NONCE_PREFIX_BYTES = 4;

/** @provenance design — 1 MiB: a chunk is the unit held in memory while streaming. */
const CHUNK_BYTES = 1024 * 1024;
/** @provenance external — OWASP's minimum scrypt cost (N = 2^15, r = 8, p = 1), about 32 MiB and 70 ms. */
const SCRYPT_LOG2_N = 15;
/** @provenance external — same OWASP row as above. */
const SCRYPT_R = 8;
/** @provenance external — same OWASP row as above. */
const SCRYPT_P = 1;
/** @provenance cap — header-controlled cost is bounded so a hostile file cannot demand gigabytes. */
const MAX_LOG2_N = 20;
/** @provenance cap — a hostile header cannot make the reader allocate more than this per chunk. */
const MAX_CHUNK_BYTES = 16 * 1024 * 1024;
/** @provenance derived — 128 * N * r is scrypt's memory use; double it for node's accounting slack. */
const scryptMaxmem = (log2N: number, r: number): number => 256 * 2 ** log2N * r;
/** @provenance design — shorter passwords are refused; the key is only as strong as this. */
export const MIN_BACKUP_PASSWORD_BYTES = 8;

export type BackupCryptoErrorCode =
  | "password_required"
  | "password_too_short"
  | "wrong_password"
  | "corrupt";

export class BackupCryptoError extends Error {
  constructor(
    readonly code: BackupCryptoErrorCode,
    message: string
  ) {
    super(message);
    this.name = "BackupCryptoError";
  }
}

export function assertUsablePassword(password: string): void {
  if (Buffer.byteLength(password, "utf8") < MIN_BACKUP_PASSWORD_BYTES) {
    throw new BackupCryptoError(
      "password_too_short",
      `The backup password must be at least ${MIN_BACKUP_PASSWORD_BYTES} characters long.`
    );
  }
}

/** NFKC so the same typed password derives the same key on every platform and keyboard layout. */
async function deriveKey(
  password: string,
  salt: Buffer,
  log2N: number,
  r: number,
  p: number
): Promise<Buffer> {
  return scrypt(password.normalize("NFKC"), salt, 32, {
    N: 2 ** log2N,
    r,
    p,
    maxmem: scryptMaxmem(log2N, r)
  });
}

function nonceFor(prefix: Buffer, counter: number): Buffer {
  const nonce = Buffer.alloc(12);
  prefix.copy(nonce, 0);
  nonce.writeBigUInt64BE(BigInt(counter), NONCE_PREFIX_BYTES);
  return nonce;
}

function aadFor(header: Buffer, last: boolean): Buffer {
  return Buffer.concat([header, Buffer.from([last ? 1 : 0])]);
}

async function closeQuietly(handle: FileHandle): Promise<void> {
  try {
    await handle.close();
  } catch (error) {
    noteSuppressedError("backup-crypto.close", error, "best-effort");
  }
}

async function readFully(handle: FileHandle, size: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(size);
  let filled = 0;
  while (filled < size) {
    const { bytesRead } = await handle.read(buffer, filled, size - filled, position + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return filled === size ? buffer : buffer.subarray(0, filled);
}

/** True when `filePath` starts with the encrypted-backup header. */
export async function isEncryptedBackup(filePath: string): Promise<boolean> {
  const handle = await open(filePath, "r");
  try {
    const head = await readFully(handle, MAGIC.length, 0);
    return head.equals(MAGIC);
  } finally {
    await handle.close();
  }
}

function sealChunk(
  key: Buffer,
  header: Buffer,
  prefix: Buffer,
  counter: number,
  plain: Buffer,
  last: boolean
): Buffer {
  const cipher = createCipheriv("aes-256-gcm", key, nonceFor(prefix, counter), {
    authTagLength: TAG_BYTES
  });
  cipher.setAAD(aadFor(header, last));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([body, cipher.getAuthTag()]);
}

/** Seal `sourcePath` into `destPath` (written under a partial name, then renamed into place). */
export async function encryptBackupFile(
  sourcePath: string,
  destPath: string,
  password: string
): Promise<void> {
  assertUsablePassword(password);
  const salt = randomBytes(SALT_BYTES);
  const prefix = randomBytes(NONCE_PREFIX_BYTES);
  const header = Buffer.alloc(HEADER_BYTES);
  MAGIC.copy(header, 0);
  header.writeUInt8(FORMAT_VERSION, 8);
  header.writeUInt8(SCRYPT_LOG2_N, 9);
  header.writeUInt8(SCRYPT_R, 10);
  header.writeUInt8(SCRYPT_P, 11);
  salt.copy(header, 12);
  prefix.copy(header, 28);
  header.writeUInt32BE(CHUNK_BYTES, 32);
  const key = await deriveKey(password, salt, SCRYPT_LOG2_N, SCRYPT_R, SCRYPT_P);

  const partial = `${destPath}.partial`;
  const input = await open(sourcePath, "r");
  const output = await open(partial, "w", 0o600);
  try {
    await output.write(header);
    let position = 0;
    let current = await readFully(input, CHUNK_BYTES, position);
    position += current.length;
    for (let counter = 0; ; counter += 1) {
      const next = await readFully(input, CHUNK_BYTES, position);
      position += next.length;
      const last = next.length === 0;
      await output.write(sealChunk(key, header, prefix, counter, current, last));
      if (last) break;
      current = next;
    }
    await output.sync();
    await output.close();
    await input.close();
    await rename(partial, destPath);
  } catch (error) {
    await closeQuietly(output);
    await closeQuietly(input);
    await rm(partial, { force: true });
    throw error;
  }
}

function parseHeader(header: Buffer): {
  log2N: number;
  r: number;
  p: number;
  salt: Buffer;
  prefix: Buffer;
  chunkBytes: number;
} {
  const corrupt = (): never => {
    throw new BackupCryptoError("corrupt", "This file is not a readable Mokun backup.");
  };
  if (header.length < HEADER_BYTES || !header.subarray(0, MAGIC.length).equals(MAGIC)) corrupt();
  if (header.readUInt8(8) !== FORMAT_VERSION) {
    throw new BackupCryptoError(
      "corrupt",
      "This backup was encrypted by a newer Mokun. Update Mokun to open it."
    );
  }
  const log2N = header.readUInt8(9);
  const r = header.readUInt8(10);
  const p = header.readUInt8(11);
  const chunkBytes = header.readUInt32BE(32);
  if (log2N < 10 || log2N > MAX_LOG2_N || r < 1 || r > 32 || p < 1 || p > 16) corrupt();
  if (chunkBytes < 1 || chunkBytes > MAX_CHUNK_BYTES) corrupt();
  return {
    log2N,
    r,
    p,
    salt: header.subarray(12, 12 + SALT_BYTES),
    prefix: header.subarray(28, 28 + NONCE_PREFIX_BYTES),
    chunkBytes
  };
}

/**
 * Open `sourcePath` into `destPath`. A chunk that fails authentication is a
 * wrong password when it is the first one (the key is wrong for all of them)
 * and damage or tampering afterwards.
 */
export async function decryptBackupFile(
  sourcePath: string,
  destPath: string,
  password: string | undefined
): Promise<void> {
  if (!password) {
    throw new BackupCryptoError(
      "password_required",
      "This backup is password protected. Enter its password to restore it."
    );
  }
  const input = await open(sourcePath, "r");
  const partial = `${destPath}.partial`;
  let output: FileHandle | null = null;
  try {
    const header = await readFully(input, HEADER_BYTES, 0);
    const params = parseHeader(header);
    const total = (await input.stat()).size;
    const key = await deriveKey(password, params.salt, params.log2N, params.r, params.p);
    output = await open(partial, "w", 0o600);
    const record = params.chunkBytes + TAG_BYTES;
    let position = HEADER_BYTES;
    for (let counter = 0; ; counter += 1) {
      const sealed = await readFully(input, record, position);
      position += sealed.length;
      if (sealed.length < TAG_BYTES) {
        throw new BackupCryptoError("corrupt", "The backup file is incomplete.");
      }
      const last = position >= total;
      const decipher = createDecipheriv("aes-256-gcm", key, nonceFor(params.prefix, counter), {
        authTagLength: TAG_BYTES
      });
      decipher.setAAD(aadFor(header, last));
      decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
      let plain: Buffer;
      try {
        plain = Buffer.concat([
          decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)),
          decipher.final()
        ]);
      } catch {
        throw counter === 0
          ? new BackupCryptoError(
              "wrong_password",
              "Wrong password, or the backup file was changed."
            )
          : new BackupCryptoError(
              "corrupt",
              "The backup file is damaged or was changed, so nothing was restored."
            );
      }
      await output.write(plain);
      if (last) break;
    }
    await output.close();
    output = null;
    await rename(partial, destPath);
  } catch (error) {
    if (output) await closeQuietly(output);
    await rm(partial, { force: true });
    throw error;
  } finally {
    await input.close();
  }
}
