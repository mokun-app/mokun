// encode-video — image frames → H.264 MP4 with AVAssetWriter (design video
// export, packages/runtime/src/tools/artifact/artifact-video.ts). Request:
//   { "frames": ["/tmp/…/frame-00000.png", …], "fps": 30, "width": 1280,
//     "height": 800, "out": "/tmp/…/clip.mp4", "audio": "/tmp/…/sound.wav" }
// Frame i is shown at i / fps; the session ends at frames / fps, so the file
// lasts exactly frames / fps seconds. Odd sizes round down to even (H.264).
// "audio" is optional: a sound file that becomes an AAC track (VideoAudio.swift),
// cut at the end of the clip; a shorter file leaves the track shorter. A request
// without it gives the file it always did. The "encode-video" capability reports
// "audio": true so a runtime never sends a soundtrack to a helper that would drop it.

import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation

func encodeVideo(_ request: [String: Any]) async throws -> [String: Any] {
  guard let frames = request["frames"] as? [String], !frames.isEmpty,
    let out = request["out"] as? String
  else { throw HelperError("encode-video needs frames and out") }
  let fps = (request["fps"] as? Int) ?? Int((request["fps"] as? Double) ?? 30)
  guard fps >= 1, fps <= 120 else { throw HelperError("fps must be 1…120") }
  let first = try loadImage(at: URL(fileURLWithPath: frames[0]))
  let width = max(2, ((request["width"] as? Int) ?? first.width) & ~1)
  let height = max(2, ((request["height"] as? Int) ?? first.height) & ~1)

  let url = URL(fileURLWithPath: out)
  try? FileManager.default.removeItem(at: url)
  let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
  // ~0.15 bit per pixel per frame: crisp UI edges and text without bloating long clips.
  let bitrate = min(40_000_000, max(1_000_000, Int(Double(width * height * fps) * 0.15)))
  let input = AVAssetWriterInput(
    mediaType: .video,
    outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: width,
      AVVideoHeightKey: height,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: bitrate,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        AVVideoMaxKeyFrameIntervalKey: fps * 2,
        AVVideoAllowFrameReorderingKey: false
      ] as [String: Any]
    ]
  )
  input.expectsMediaDataInRealTime = false
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(
    assetWriterInput: input,
    sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: width,
      kCVPixelBufferHeightKey as String: height
    ]
  )
  guard writer.canAdd(input) else { throw HelperError("cannot add an H.264 track") }
  writer.add(input)
  var audio: AudioTrackPump?
  if let audioPath = request["audio"] as? String, !audioPath.isEmpty {
    audio = try await AudioTrackPump.make(path: audioPath, writer: writer)
  }
  guard writer.startWriting() else {
    throw HelperError("cannot start writing: \(writer.error.map { String(describing: $0) } ?? "unknown")")
  }
  writer.startSession(atSourceTime: .zero)
  try audio?.start()

  let timescale = CMTimeScale(fps)
  let end = CMTime(value: CMTimeValue(frames.count), timescale: timescale)
  // How far ahead of the frame being written the audio is kept, so the writer can interleave the tracks.
  let audioLead = CMTime(value: 1, timescale: 2)
  for (index, path) in frames.enumerated() {
    let now = CMTime(value: CMTimeValue(index), timescale: timescale)
    let audioBound = CMTimeMinimum(CMTimeAdd(now, audioLead), end)
    while !input.isReadyForMoreMediaData {
      if writer.status == .failed { break }
      // The writer holds video back until audio has caught up past its interleaving window,
      // whose size it does not publish: feed whatever audio the input takes.
      _ = audio?.pump(before: end)
      try await Task.sleep(nanoseconds: 2_000_000)
    }
    if writer.status == .failed { break }
    let image = index == 0 ? first : try loadImage(at: URL(fileURLWithPath: path))
    guard let pool = adaptor.pixelBufferPool else { throw HelperError("no pixel buffer pool") }
    var buffer: CVPixelBuffer?
    guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess, let buffer else {
      throw HelperError("cannot allocate frame \(index)")
    }
    CVPixelBufferLockBaseAddress(buffer, [])
    guard let context = CGContext(
      data: CVPixelBufferGetBaseAddress(buffer), width: width, height: height, bitsPerComponent: 8,
      bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
      space: CGColorSpace(name: CGColorSpace.sRGB)!,
      bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    ) else {
      CVPixelBufferUnlockBaseAddress(buffer, [])
      throw HelperError("cannot draw frame \(index)")
    }
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    // Top-left anchored: a frame one pixel larger than the even size loses its last row/column.
    context.draw(image, in: CGRect(x: 0, y: height - image.height, width: image.width, height: image.height))
    CVPixelBufferUnlockBaseAddress(buffer, [])
    guard adaptor.append(buffer, withPresentationTime: now) else {
      throw HelperError("cannot append frame \(index): \(writer.error.map { String(describing: $0) } ?? "unknown")")
    }
    _ = audio?.pump(before: audioBound)
  }
  input.markAsFinished()
  try await audio?.drain(until: end, writer: writer)
  writer.endSession(atSourceTime: end)
  await writer.finishWriting()
  guard writer.status == .completed else {
    throw HelperError("video encoding failed: \(writer.error.map { String(describing: $0) } ?? "unknown")")
  }
  return [
    "path": out,
    "frames": frames.count,
    "width": width,
    "height": height,
    "duration": Double(frames.count) / Double(fps),
    "audio": audio != nil
  ]
}
