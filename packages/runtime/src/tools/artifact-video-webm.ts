/**
 * A minimal WebM (Matroska) muxer for one video track of encoded VP8/VP9
 * chunks and, optionally, one Opus audio track — the container side of the
 * deterministic WebM export (`artifact-video-encode.ts`; the chunks come from
 * WebCodecs in the bundled Chromium). Everything is in memory, so every size
 * is known up front: an EBML header, then a Segment of SeekHead → Info →
 * Tracks → Clusters → Cues. A new cluster starts at every key frame (and
 * before the int16 relative timecode would overflow), the audio packets sit
 * in the cluster that covers their time, and the Cues point at each cluster,
 * so players can seek.
 */

export interface WebmChunk {
  /** Presentation time in microseconds. */
  timestampUs: number;
  key: boolean;
  data: Uint8Array;
}

export interface WebmTrack {
  codec: "vp8" | "vp9";
  width: number;
  height: number;
  fps: number;
  /** Whole clip length in milliseconds. */
  durationMs: number;
}

export interface WebmAudioTrack {
  codec: "opus";
  sampleRate: number;
  channels: number;
  /** Samples the decoder drops from the start (the encoder's look-ahead, at 48 kHz). */
  preSkip: number;
  /** The encoder's own Opus identification header, when it reports one. */
  head?: Uint8Array;
}

const ID = {
  EBML: 0x1a45dfa3,
  EBMLVersion: 0x4286,
  EBMLReadVersion: 0x42f7,
  EBMLMaxIDLength: 0x42f2,
  EBMLMaxSizeLength: 0x42f3,
  DocType: 0x4282,
  DocTypeVersion: 0x4287,
  DocTypeReadVersion: 0x4285,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekID: 0x53ab,
  SeekPosition: 0x53ac,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  MuxingApp: 0x4d80,
  WritingApp: 0x5741,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackUID: 0x73c5,
  TrackType: 0x83,
  FlagLacing: 0x9c,
  CodecID: 0x86,
  DefaultDuration: 0x23e383,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  SeekPreRoll: 0x56bb,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1
} as const;

type Part = Uint8Array;

/** The decoder warm-up before a seek target that Opus in Matroska asks for (RFC 7845). @provenance external */
const OPUS_SEEK_PRE_ROLL_NS = 80_000_000;

function concat(parts: readonly Part[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function idBytes(id: number): Uint8Array {
  const bytes: number[] = [];
  for (let value = id; value > 0; value = Math.floor(value / 256)) bytes.unshift(value & 0xff);
  return Uint8Array.from(bytes);
}

/** EBML variable-length size: the shortest width whose all-ones value stays reserved. */
function sizeBytes(size: number): Uint8Array {
  let width = 1;
  while (size >= 2 ** (7 * width) - 1) width += 1;
  const out = new Uint8Array(width);
  let value = size;
  for (let index = width - 1; index >= 0; index -= 1) {
    out[index] = value & 0xff;
    value = Math.floor(value / 256);
  }
  out[0] = (out[0] ?? 0) | (1 << (8 - width));
  return out;
}

function uintBytes(value: number, width?: number): Uint8Array {
  const bytes: number[] = [];
  for (let rest = value; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest & 0xff);
  if (bytes.length === 0) bytes.push(0);
  while (width !== undefined && bytes.length < width) bytes.unshift(0);
  return Uint8Array.from(bytes);
}

function element(id: number, payload: Uint8Array): Uint8Array {
  return concat([idBytes(id), sizeBytes(payload.length), payload]);
}

const master = (id: number, children: readonly Part[]): Uint8Array => element(id, concat(children));
const uint = (id: number, value: number, width?: number): Uint8Array =>
  element(id, uintBytes(value, width));
const text = (id: number, value: string): Uint8Array =>
  element(id, new TextEncoder().encode(value));

function float(id: number, value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return element(id, bytes);
}

function simpleBlock(chunk: WebmChunk, relativeMs: number, trackNumber: number): Uint8Array {
  const header = new Uint8Array(4);
  header[0] = 0x80 | trackNumber; // the track as a 1-byte vint
  new DataView(header.buffer).setInt16(1, relativeMs);
  header[3] = chunk.key ? 0x80 : 0x00;
  return element(ID.SimpleBlock, concat([header, chunk.data]));
}

interface ClusterGroup {
  start: number;
  blocks: Array<{ ms: number; bytes: Part }>;
}

const timeMs = (chunk: WebmChunk): number => Math.round(chunk.timestampUs / 1000);

/**
 * Clusters: one per key frame, never longer than the int16 relative timecode allows; each audio
 * packet joins the last cluster that starts at or before it, and a cluster's blocks run in time order.
 */
function clusterGroups(chunks: readonly WebmChunk[], audio: readonly WebmChunk[]): ClusterGroup[] {
  const groups: ClusterGroup[] = [];
  for (const chunk of chunks) {
    const ms = timeMs(chunk);
    let current = groups.at(-1);
    if (!current || chunk.key || ms - current.start > 30_000) {
      current = { start: ms, blocks: [] };
      groups.push(current);
    }
    current.blocks.push({ ms, bytes: simpleBlock(chunk, ms - current.start, 1) });
  }
  for (const packet of audio) {
    const ms = timeMs(packet);
    const group = groups.findLast((candidate) => candidate.start <= ms) ?? groups[0];
    group?.blocks.push({ ms, bytes: simpleBlock(packet, ms - group.start, 2) });
  }
  for (const group of groups) group.blocks.sort((a, b) => a.ms - b.ms);
  return groups;
}

/** RFC 7845 identification header: the Matroska CodecPrivate of an Opus track. */
function opusHead(track: WebmAudioTrack): Uint8Array {
  if (track.head) return track.head;
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode("OpusHead"));
  const view = new DataView(head.buffer);
  head[8] = 1; // version
  head[9] = track.channels;
  view.setUint16(10, track.preSkip, true);
  view.setUint32(12, track.sampleRate, true);
  // bytes 16-17: output gain 0; byte 18: channel mapping family 0 (mono / stereo)
  return head;
}

function audioEntry(track: WebmAudioTrack): Uint8Array {
  const preSkipNs = Math.round((track.preSkip * 1e9) / 48_000);
  return master(ID.TrackEntry, [
    uint(ID.TrackNumber, 2),
    uint(ID.TrackUID, 2),
    uint(ID.TrackType, 2),
    uint(ID.FlagLacing, 0),
    text(ID.CodecID, "A_OPUS"),
    element(ID.CodecPrivate, opusHead(track)),
    uint(ID.CodecDelay, preSkipNs),
    uint(ID.SeekPreRoll, OPUS_SEEK_PRE_ROLL_NS),
    master(ID.Audio, [
      float(ID.SamplingFrequency, track.sampleRate),
      uint(ID.Channels, track.channels)
    ])
  ]);
}

/**
 * Mux encoded chunks (decode order = presentation order: no B-frames) into a WebM file; `audio`
 * adds the Opus packets as a second track.
 */
export function muxWebm(
  track: WebmTrack,
  chunks: readonly WebmChunk[],
  audio?: { track: WebmAudioTrack; chunks: readonly WebmChunk[] }
): Uint8Array {
  if (chunks.length === 0 || !chunks[0]!.key) throw new Error("WebM needs a key frame first");
  const header = master(ID.EBML, [
    uint(ID.EBMLVersion, 1),
    uint(ID.EBMLReadVersion, 1),
    uint(ID.EBMLMaxIDLength, 4),
    uint(ID.EBMLMaxSizeLength, 8),
    text(ID.DocType, "webm"),
    uint(ID.DocTypeVersion, 4),
    uint(ID.DocTypeReadVersion, 2)
  ]);
  const info = master(ID.Info, [
    uint(ID.TimecodeScale, 1_000_000),
    text(ID.MuxingApp, "Mokun"),
    text(ID.WritingApp, "Mokun"),
    float(ID.Duration, track.durationMs)
  ]);
  const tracks = master(ID.Tracks, [
    master(ID.TrackEntry, [
      uint(ID.TrackNumber, 1),
      uint(ID.TrackUID, 1),
      uint(ID.TrackType, 1),
      uint(ID.FlagLacing, 0),
      text(ID.CodecID, track.codec === "vp9" ? "V_VP9" : "V_VP8"),
      uint(ID.DefaultDuration, Math.round(1e9 / track.fps)),
      master(ID.Video, [uint(ID.PixelWidth, track.width), uint(ID.PixelHeight, track.height)])
    ]),
    ...(audio ? [audioEntry(audio.track)] : [])
  ]);
  const clusters = clusterGroups(chunks, audio?.chunks ?? []).map((group) => ({
    start: group.start,
    bytes: master(ID.Cluster, [uint(ID.Timecode, group.start), ...group.blocks.map((b) => b.bytes)])
  }));
  // Positions are relative to the Segment payload; fixed 8-byte positions keep the SeekHead size constant.
  const seekEntry = (id: number, position: number): Uint8Array =>
    master(ID.Seek, [element(ID.SeekID, idBytes(id)), uint(ID.SeekPosition, position, 8)]);
  const seekHeadSize = master(ID.SeekHead, [
    seekEntry(ID.Info, 0),
    seekEntry(ID.Tracks, 0),
    seekEntry(ID.Cues, 0)
  ]).length;
  const infoAt = seekHeadSize;
  const tracksAt = infoAt + info.length;
  let offset = tracksAt + tracks.length;
  const cuePoints: Part[] = [];
  for (const cluster of clusters) {
    cuePoints.push(
      master(ID.CuePoint, [
        uint(ID.CueTime, cluster.start),
        master(ID.CueTrackPositions, [uint(ID.CueTrack, 1), uint(ID.CueClusterPosition, offset)])
      ])
    );
    offset += cluster.bytes.length;
  }
  const cues = master(ID.Cues, cuePoints);
  const seekHead = master(ID.SeekHead, [
    seekEntry(ID.Info, infoAt),
    seekEntry(ID.Tracks, tracksAt),
    seekEntry(ID.Cues, offset)
  ]);
  const segment = master(ID.Segment, [
    seekHead,
    info,
    tracks,
    ...clusters.map((cluster) => cluster.bytes),
    cues
  ]);
  return concat([header, segment]);
}
