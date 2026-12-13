/**
 * How long a recording is, from its container header — dependency-free and the
 * same on every platform (the folder transcription estimate needs it before
 * anything is decoded). Reads only headers / a few boxes, never the audio.
 *
 * Exact: WAV, AIFF, FLAC, MP4 family (m4a/mp4/mov/m4v), CAF with a packet
 * table, Ogg (Opus/Vorbis), MP3 with a Xing/Info/VBRI header. Estimated from
 * size and the first frame's bitrate: other MP3s (CBR), raw AAC (ADTS).
 */

import { open, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface MediaDuration {
  seconds: number;
  /** false when derived from file size and a bitrate. */
  exact: boolean;
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

function ok(seconds: number, exact = true): MediaDuration | null {
  return Number.isFinite(seconds) && seconds > 0 ? { seconds, exact } : null;
}

async function wav(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  let pos = 12;
  let byteRate = 0;
  while (pos + 8 <= size) {
    const head = await readAt(handle, pos, 16);
    if (head.length < 8) break;
    const id = head.toString("latin1", 0, 4);
    const length = head.readUInt32LE(4);
    if (id === "fmt " && head.length >= 16)
      byteRate = (await readAt(handle, pos + 8, 12)).readUInt32LE(8);
    if (id === "data") return byteRate ? ok(Math.min(length, size - pos - 8) / byteRate) : null;
    pos += 8 + length + (length % 2);
  }
  return null;
}

/** IEEE 754 80-bit extended (AIFF sample rate). */
function extended80(buffer: Buffer, offset: number): number {
  const exponent = buffer.readUInt16BE(offset) & 0x7fff;
  const mantissa = buffer.readUInt32BE(offset + 2) * 2 ** 32 + buffer.readUInt32BE(offset + 6);
  return mantissa * 2 ** (exponent - 16383 - 63);
}

async function aiff(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  let pos = 12;
  while (pos + 8 <= size) {
    const head = await readAt(handle, pos, 8);
    if (head.length < 8) break;
    const length = head.readUInt32BE(4);
    if (head.toString("latin1", 0, 4) === "COMM") {
      const comm = await readAt(handle, pos + 8, 18);
      return comm.length >= 18 ? ok(comm.readUInt32BE(2) / extended80(comm, 8)) : null;
    }
    pos += 8 + length + (length % 2);
  }
  return null;
}

async function flac(handle: FileHandle): Promise<MediaDuration | null> {
  const info = await readAt(handle, 8, 18); // first metadata block is STREAMINFO
  if (info.length < 18) return null;
  const rate = (info[10]! << 12) | (info[11]! << 4) | (info[12]! >> 4);
  const samples = (info[13]! & 0x0f) * 2 ** 32 + info.readUInt32BE(14);
  return rate ? ok(samples / rate) : null;
}

/** Walk boxes in [start, end) and return the payload range of `type`. */
async function findBox(
  handle: FileHandle,
  start: number,
  end: number,
  type: string
): Promise<{ start: number; end: number } | null> {
  let pos = start;
  while (pos + 8 <= end) {
    const head = await readAt(handle, pos, 16);
    if (head.length < 8) return null;
    let length = head.readUInt32BE(0);
    let header = 8;
    if (length === 1 && head.length >= 16) {
      length = Number(head.readBigUInt64BE(8));
      header = 16;
    } else if (length === 0) length = end - pos;
    if (length < header) return null;
    if (head.toString("latin1", 4, 8) === type) return { start: pos + header, end: pos + length };
    pos += length;
  }
  return null;
}

async function mp4(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  const moov = await findBox(handle, 0, size, "moov");
  if (!moov) return null;
  const mvhd = await findBox(handle, moov.start, moov.end, "mvhd");
  if (!mvhd) return null;
  const body = await readAt(handle, mvhd.start, 32);
  if (body.length < 20) return null;
  if (body[0] === 1)
    return body.length >= 32 ? ok(Number(body.readBigUInt64BE(24)) / body.readUInt32BE(20)) : null;
  return ok(body.readUInt32BE(16) / body.readUInt32BE(12));
}

async function caf(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  let pos = 8;
  let rate = 0;
  let bytesPerPacket = 0;
  let framesPerPacket = 0;
  while (pos + 12 <= size) {
    const head = await readAt(handle, pos, 12);
    if (head.length < 12) break;
    const type = head.toString("latin1", 0, 4);
    const length = Number(head.readBigInt64BE(4));
    const body = pos + 12;
    if (type === "desc") {
      const desc = await readAt(handle, body, 32);
      rate = desc.readDoubleBE(0);
      // sampleRate f64, formatID, formatFlags, bytesPerPacket, framesPerPacket, …
      bytesPerPacket = desc.readUInt32BE(16);
      framesPerPacket = desc.readUInt32BE(20);
    } else if (type === "pakt" && rate) {
      const pakt = await readAt(handle, body, 16);
      return ok(Number(pakt.readBigInt64BE(8)) / rate);
    } else if (type === "data" && rate && bytesPerPacket && framesPerPacket) {
      const dataBytes = length < 0 ? size - body - 4 : length - 4; // 4-byte edit count
      return ok(((dataBytes / bytesPerPacket) * framesPerPacket) / rate);
    }
    if (length < 0) break;
    pos = body + length;
  }
  return null;
}

async function ogg(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  const first = await readAt(handle, 0, 128);
  const opus = first.indexOf("OpusHead", 0, "latin1");
  const vorbis = first.indexOf("\x01vorbis", 0, "latin1");
  const rate = opus >= 0 ? 48_000 : vorbis >= 0 ? first.readUInt32LE(vorbis + 12) : 0;
  if (!rate) return null;
  const preSkip = opus >= 0 ? first.readUInt16LE(opus + 10) : 0;
  const tailStart = Math.max(0, size - 65_536);
  const tail = await readAt(handle, tailStart, size - tailStart);
  const last = tail.lastIndexOf("OggS", tail.length, "latin1");
  if (last < 0 || last + 14 > tail.length) return null;
  return ok((Number(tail.readBigUInt64LE(last + 6)) - preSkip) / rate);
}

const MP3_BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const MP3_RATES: Record<number, number[]> = {
  3: [44_100, 48_000, 32_000],
  2: [22_050, 24_000, 16_000],
  0: [11_025, 12_000, 8_000]
};

async function mp3(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  let start = 0;
  const id3 = await readAt(handle, 0, 10);
  if (id3.toString("latin1", 0, 3) === "ID3") {
    start =
      10 +
      (((id3[6]! & 0x7f) << 21) |
        ((id3[7]! & 0x7f) << 14) |
        ((id3[8]! & 0x7f) << 7) |
        (id3[9]! & 0x7f));
  }
  const window = await readAt(handle, start, 4096);
  for (let i = 0; i + 4 <= window.length; i++) {
    if (window[i] !== 0xff || (window[i + 1]! & 0xe0) !== 0xe0) continue;
    const version = (window[i + 1]! >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (window[i + 1]! >> 1) & 0x03; // 1 = Layer III
    const bitrateIndex = window[i + 2]! >> 4;
    const rateIndex = (window[i + 2]! >> 2) & 0x03;
    if (
      version === 1 ||
      layer !== 1 ||
      bitrateIndex === 0 ||
      bitrateIndex === 15 ||
      rateIndex === 3
    )
      continue;
    const rate = MP3_RATES[version]![rateIndex]!;
    const samplesPerFrame = version === 3 ? 1152 : 576;
    const mono = window[i + 3]! >> 6 === 3;
    const sideInfo = version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17;
    const xing = window.toString("latin1", i + 4 + sideInfo, i + 8 + sideInfo);
    if ((xing === "Xing" || xing === "Info") && window[i + 11 + sideInfo]! & 0x01) {
      return ok((window.readUInt32BE(i + 12 + sideInfo) * samplesPerFrame) / rate);
    }
    if (window.toString("latin1", i + 36, i + 40) === "VBRI")
      return ok((window.readUInt32BE(i + 50) * samplesPerFrame) / rate);
    const kbps = (version === 3 ? MP3_BITRATES_V1_L3 : MP3_BITRATES_V2_L3)[bitrateIndex]!;
    return ok(((size - start - i) * 8) / (kbps * 1000), false);
  }
  return null;
}

async function adts(handle: FileHandle, size: number): Promise<MediaDuration | null> {
  // No index in raw AAC: average the bitrate over the first frames.
  const window = await readAt(handle, 0, 65_536);
  const rates = [
    96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000, 12_000, 11_025, 8_000,
    7_350
  ];
  let pos = 0;
  let frames = 0;
  let bytes = 0;
  let rate = 0;
  while (pos + 7 <= window.length && window[pos] === 0xff && (window[pos + 1]! & 0xf6) === 0xf0) {
    rate = rates[(window[pos + 2]! >> 2) & 0x0f] ?? 0;
    const length =
      ((window[pos + 3]! & 0x03) << 11) | (window[pos + 4]! << 3) | (window[pos + 5]! >> 5);
    if (!length) break;
    frames += 1;
    bytes += length;
    pos += length;
  }
  if (!frames || !rate) return null;
  return ok((size / (bytes / frames)) * (1024 / rate), false);
}

/** Duration of an audio/video file, or null when its container is not understood. */
export async function readMediaDuration(filePath: string): Promise<MediaDuration | null> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(filePath, "r");
    const { size } = await handle.stat();
    const magic = await readAt(handle, 0, 12);
    const tag = magic.toString("latin1", 0, 4);
    if (tag === "RIFF" && magic.toString("latin1", 8, 12) === "WAVE")
      return await wav(handle, size);
    if (tag === "FORM" && /^AIF[FC]$/.test(magic.toString("latin1", 8, 12)))
      return await aiff(handle, size);
    if (tag === "fLaC") return await flac(handle);
    if (tag === "caff") return await caf(handle, size);
    if (tag === "OggS") return await ogg(handle, size);
    if (
      magic.toString("latin1", 4, 8) === "ftyp" ||
      ["moov", "mdat", "wide", "free"].includes(magic.toString("latin1", 4, 8))
    )
      return await mp4(handle, size);
    const ext = path.extname(filePath).slice(1).toLowerCase();
    if (ext === "aac" && magic[0] === 0xff) return await adts(handle, size);
    if (tag.startsWith("ID3") || (magic[0] === 0xff && (magic[1]! & 0xe0) === 0xe0))
      return await mp3(handle, size);
    return null;
  } catch (error) {
    noteSuppressedError("media-duration.readMediaDuration", error, "probe");
    return null;
  } finally {
    await handle?.close();
  }
}
