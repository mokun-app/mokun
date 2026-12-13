// The soundtrack of an encode-video clip: an audio file (the runtime's 48 kHz stereo WAV) read as
// PCM and written as an AAC track of the same AVAssetWriter, interleaved with the frames by
// presentation time. VideoEncode.swift owns the clip; this owns only the audio input.

import AVFoundation
import CoreMedia
import Foundation

final class AudioTrackPump {
  /// Rate and channels the track is read and written at; the reader converts whatever the file holds.
  private static let sampleRate = 48_000
  private static let channels = 2
  private static let bitrate = 160_000

  private let reader: AVAssetReader
  private let output: AVAssetReaderTrackOutput
  private let input: AVAssetWriterInput
  private var pending: CMSampleBuffer?
  private var finished = false

  private init(reader: AVAssetReader, output: AVAssetReaderTrackOutput, input: AVAssetWriterInput) {
    self.reader = reader
    self.output = output
    self.input = input
  }

  /// Reads `path` and adds an AAC input to `writer` (before it starts writing).
  static func make(path: String, writer: AVAssetWriter) async throws -> AudioTrackPump {
    let asset = AVURLAsset(url: URL(fileURLWithPath: path))
    guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
      throw HelperError("the soundtrack has no audio track")
    }
    let reader = try AVAssetReader(asset: asset)
    let pcm: [String: Any] = [
      AVFormatIDKey: kAudioFormatLinearPCM,
      AVSampleRateKey: sampleRate,
      AVNumberOfChannelsKey: channels,
      AVLinearPCMBitDepthKey: 16,
      AVLinearPCMIsFloatKey: false,
      AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false
    ]
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: pcm)
    guard reader.canAdd(output) else { throw HelperError("cannot read the soundtrack") }
    reader.add(output)
    let aac: [String: Any] = [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: sampleRate,
      AVNumberOfChannelsKey: channels,
      AVEncoderBitRateKey: bitrate
    ]
    let input = AVAssetWriterInput(mediaType: .audio, outputSettings: aac)
    input.expectsMediaDataInRealTime = false
    guard writer.canAdd(input) else { throw HelperError("cannot add an AAC track") }
    writer.add(input)
    return AudioTrackPump(reader: reader, output: output, input: input)
  }

  func start() throws {
    guard reader.startReading() else {
      throw HelperError("cannot read the soundtrack: \(reader.error.map { String(describing: $0) } ?? "unknown")")
    }
  }

  /// Appends the buffers that start before `time`, as many as the input takes now. True when
  /// nothing more is due before `time` (or the file has ended); false when the input is busy.
  func pump(before time: CMTime) -> Bool {
    while !finished {
      if pending == nil {
        pending = output.copyNextSampleBuffer()
        if pending == nil {
          finish()
          return true
        }
      }
      guard let buffer = pending else { return true }
      if CMTimeCompare(CMSampleBufferGetPresentationTimeStamp(buffer), time) >= 0 { return true }
      guard input.isReadyForMoreMediaData else { return false }
      if !input.append(buffer) {
        finish()
        return true
      }
      pending = nil
    }
    return true
  }

  /// After the last frame: the rest of the audio up to `end`, waiting for the input to take it.
  func drain(until end: CMTime, writer: AVAssetWriter) async throws {
    while !finished, writer.status != .failed {
      if pump(before: end) { break }
      try await Task.sleep(nanoseconds: 2_000_000)
    }
    finish()
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    pending = nil
    input.markAsFinished()
  }
}
