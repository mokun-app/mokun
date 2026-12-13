// mokun-platform — macOS platform services helper (Chat-Cowork-Folder-Parity D6).
//
// Contract v1: `mokun-platform <subcommand> '<json request>'` (or `-` to read
// the request from stdin — used for passwords and long op lists) prints ONE JSON
// object on stdout: `{ "version": 1, "ok": true, … }` or
// `{ "version": 1, "ok": false, "error": "…" }`. The runtime's only caller is
// packages/runtime/src/tools/document/platform-services.ts, which owns
// timeouts, concurrency and fallbacks. Subcommands that are not implemented
// report `available: false` in `capabilities` — never fake output.

import CoreGraphics
import AppKit
import Foundation
import ImageIO
import AVFoundation
import PDFKit
import Speech
import UniformTypeIdentifiers
import Vision

let contractVersion = 1
/// Long-edge cap for OCR rasterization (≈300 dpi on A4 / Letter).
let ocrMaxLongEdge: CGFloat = 3300

struct HelperError: Error, CustomStringConvertible {
  let description: String
  init(_ description: String) { self.description = description }
}

func emit(_ object: [String: Any]) {
  var payload = object
  payload["version"] = contractVersion
  if payload["ok"] == nil { payload["ok"] = true }
  let data = (try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys])) ?? Data("{}".utf8)
  FileHandle.standardOutput.write(data)
  FileHandle.standardOutput.write(Data("\n".utf8))
}

func fail(_ message: String) -> Never {
  emit(["ok": false, "error": message])
  exit(1)
}

func parseRequest(_ raw: String?) throws -> [String: Any] {
  // "-" reads the request from stdin: secrets (PDF passwords) never appear in the process list.
  let raw = raw == "-" ? String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) : raw
  guard let raw, !raw.isEmpty else { return [:] }
  guard let data = raw.data(using: .utf8),
    let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
  else { throw HelperError("request is not a JSON object") }
  return object
}

// MARK: - Images

func loadImage(at url: URL) throws -> CGImage {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary)
  else { throw HelperError("cannot decode image \(url.lastPathComponent)") }
  return image
}

func writePNG(_ image: CGImage, to url: URL) throws {
  guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)
  else { throw HelperError("cannot create \(url.path)") }
  CGImageDestinationAddImage(destination, image, nil)
  guard CGImageDestinationFinalize(destination) else { throw HelperError("cannot write \(url.path)") }
}

/// Render one PDF page (1-based) to an opaque RGB image.
func renderPage(_ document: PDFDocument, page index: Int, dpi: CGFloat, maxLongEdge: CGFloat) throws -> CGImage {
  guard let page = document.page(at: index - 1) else { throw HelperError("page \(index) does not exist") }
  let box = page.bounds(for: .mediaBox)
  let rotated = page.rotation % 180 != 0
  let pageWidth = rotated ? box.height : box.width
  let pageHeight = rotated ? box.width : box.height
  var scale = dpi / 72
  let longEdge = max(pageWidth, pageHeight) * scale
  if longEdge > maxLongEdge { scale *= maxLongEdge / longEdge }
  let width = max(1, Int((pageWidth * scale).rounded()))
  let height = max(1, Int((pageHeight * scale).rounded()))
  guard let context = CGContext(
    data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
    space: CGColorSpace(name: CGColorSpace.sRGB)!,
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
  ) else { throw HelperError("cannot allocate a \(width)×\(height) bitmap") }
  context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: width, height: height))
  context.scaleBy(x: scale, y: scale)
  // PDFKit applies the page's rotation and crop within this transform.
  context.concatenate(page.transform(for: .mediaBox))
  page.draw(with: .mediaBox, to: context)
  guard let image = context.makeImage() else { throw HelperError("render of page \(index) failed") }
  return image
}

// MARK: - OCR

/// Recognition quality of the lines Vision returned, independent of any
/// language: the character-weighted mean line confidence and the
/// character-weighted median line thickness in pixels of the raster Vision saw.
/// Confidence is comparable between two reads of the SAME page (the retry), not
/// across scripts or recognition models; thickness is the physical fact a
/// higher-resolution retry can change.
func lineMetrics(_ lines: [RecognizedTextObservation], width: Double, height: Double) -> (confidence: Double, heightPx: Double)? {
  var weighted = 0.0
  var chars = 0
  var thickness: [(px: Double, chars: Int)] = []
  for line in lines {
    let count = line.transcript.count
    guard count > 0 else { continue }
    weighted += Double(line.confidence) * Double(count)
    chars += count
    let across = hypot((line.topLeft.x - line.bottomLeft.x) * width, (line.topLeft.y - line.bottomLeft.y) * height)
    let along = hypot((line.topLeft.x - line.topRight.x) * width, (line.topLeft.y - line.topRight.y) * height)
    thickness.append((min(across, along), count))
  }
  guard chars > 0 else { return nil }
  var seen = 0
  var median = 0.0
  for entry in thickness.sorted(by: { $0.px < $1.px }) {
    seen += entry.chars
    median = entry.px
    if seen * 2 >= chars { break }
  }
  return (weighted / Double(chars), median)
}

func recognize(_ image: CGImage, languages: [String]) async throws -> [String: Any] {
  var request = RecognizeDocumentsRequest()
  if languages.isEmpty {
    request.textRecognitionOptions.automaticallyDetectLanguage = true
  } else {
    request.textRecognitionOptions.recognitionLanguages = languages.map { Locale.Language(identifier: $0) }
    request.textRecognitionOptions.automaticallyDetectLanguage = false
  }
  request.textRecognitionOptions.useLanguageCorrection = true
  let observations = try await request.perform(on: image)
  var texts: [String] = []
  var tables: [[[String]]] = []
  var lines: [RecognizedTextObservation] = []
  for observation in observations {
    let document = observation.document
    texts.append(document.text.transcript)
    lines.append(contentsOf: document.text.lines)
    for table in document.tables {
      tables.append(table.rows.map { row in row.map { $0.content.text.transcript } })
    }
  }
  var result: [String: Any] = ["text": texts.joined(separator: "\n\n"), "engine": "vision"]
  if let metrics = lineMetrics(lines, width: Double(image.width), height: Double(image.height)) {
    result["confidence"] = metrics.confidence
    result["lineHeightPx"] = metrics.heightPx
  }
  if !tables.isEmpty { result["tables"] = tables }
  return result
}

/// Share of recognized words (3+ letters) the system spell checker knows — the
/// page-quality signal for scripts with a dictionary and enough words to judge.
/// Scripts without one (CJK words are 1-2 letters, Thai and Korean have no
/// effective dictionary) read as 1.0 whatever Vision returned; `lineMetrics`
/// covers them.
func knownWordShare(_ text: String, languages: [String]) -> (share: Double, words: Int) {
  let checker = NSSpellChecker.shared
  checker.automaticallyIdentifiesLanguages = languages.isEmpty
  let language = languages.first.flatMap { lang in checker.availableLanguages.first { $0.hasPrefix(lang) } }
  var words = 0
  var known = 0
  text.enumerateSubstrings(in: text.startIndex..., options: .byWords) { word, _, _, _ in
    guard let word, word.count >= 3, word.allSatisfy({ $0.isLetter }) else { return }
    words += 1
    let miss = checker.checkSpelling(of: word, startingAt: 0, language: language, wrap: false, inSpellDocumentWithTag: 0, wordCount: nil)
    if miss.location == NSNotFound { known += 1 }
  }
  return (words == 0 ? 1 : Double(known) / Double(words), words)
}

func ocr(_ request: [String: Any]) async throws -> [String: Any] {
  guard let path = request["path"] as? String else { throw HelperError("ocr needs path") }
  let languages = (request["languages"] as? [String]) ?? []
  let dpi = CGFloat((request["dpi"] as? Double) ?? Double((request["dpi"] as? Int) ?? 300))

  let url = URL(fileURLWithPath: path)
  var pages: [[String: Any]] = []
  if url.pathExtension.lowercased() == "pdf" {
    guard let document = PDFDocument(url: url) else { throw HelperError("cannot open PDF") }
    if document.isLocked { throw HelperError("PDF is encrypted") }
    let wanted = (request["pages"] as? [Int]) ?? Array(1...max(1, document.pageCount))
    for index in wanted where index >= 1 && index <= document.pageCount {
      let image = try renderPage(document, page: index, dpi: min(600, max(72, dpi)), maxLongEdge: ocrMaxLongEdge * (dpi > 300 ? 1.5 : 1))
      var page = try await recognize(image, languages: languages)
      let quality = knownWordShare(page["text"] as? String ?? "", languages: languages)
      page["knownWordShare"] = quality.share
      page["words"] = quality.words
      page["page"] = index
      pages.append(page)
    }
  } else {
    let image = try loadImage(at: url)
    var page = try await recognize(image, languages: languages)
    let quality = knownWordShare(page["text"] as? String ?? "", languages: languages)
    page["knownWordShare"] = quality.share
    page["words"] = quality.words
    page["page"] = 1
    pages.append(page)
  }
  return ["pages": pages]
}

// MARK: - Rasterize / decode

func rasterizePDF(_ request: [String: Any]) throws -> [String: Any] {
  guard let path = request["path"] as? String, let outDir = request["outDir"] as? String else {
    throw HelperError("rasterize-pdf needs path and outDir")
  }
  guard let document = PDFDocument(url: URL(fileURLWithPath: path)) else { throw HelperError("cannot open PDF") }
  if document.isLocked { throw HelperError("PDF is encrypted") }
  let dpi = CGFloat((request["dpi"] as? Double) ?? 150)
  let longEdge = CGFloat((request["longEdge"] as? Double) ?? 4096)
  let wanted = (request["pages"] as? [Int]) ?? Array(1...max(1, document.pageCount))
  try FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
  var images: [[String: Any]] = []
  for index in wanted where index >= 1 && index <= document.pageCount {
    let image = try renderPage(document, page: index, dpi: dpi, maxLongEdge: longEdge)
    let file = URL(fileURLWithPath: outDir).appendingPathComponent(String(format: "page-%04d.png", index))
    try writePNG(image, to: file)
    images.append(["page": index, "path": file.path, "width": image.width, "height": image.height])
  }
  return ["images": images, "pageCount": document.pageCount]
}

func decodeImage(_ request: [String: Any]) throws -> [String: Any] {
  guard let path = request["path"] as? String, let outPath = request["outPath"] as? String else {
    throw HelperError("decode-image needs path and outPath")
  }
  let image = try loadImage(at: URL(fileURLWithPath: path))
  try writePNG(image, to: URL(fileURLWithPath: outPath))
  return ["path": outPath, "width": image.width, "height": image.height]
}

// MARK: - Transcription (SpeechAnalyzer / SpeechTranscriber, macOS 26)

struct TranscriptSegment: Sendable {
  let start: Double
  let end: Double
  let text: String
}

/// Audio of a video (or the audio file itself) as something AVAudioFile reads.
func audioURL(for url: URL, tempDir: URL) async throws -> URL {
  let audioExtensions: Set<String> = ["m4a", "mp3", "wav", "aiff", "aif", "caf", "aac", "flac"]
  if audioExtensions.contains(url.pathExtension.lowercased()) { return url }
  let asset = AVURLAsset(url: url)
  guard let session = AVAssetExportSession(asset: asset, presetName: AVAssetExportPresetAppleM4A) else {
    throw HelperError("cannot read the audio track of this file")
  }
  let out = tempDir.appendingPathComponent("audio.m4a")
  try await session.export(to: out, as: .m4a)
  return out
}

func transcribe(_ request: [String: Any]) async throws -> [String: Any] {
  guard let path = request["path"] as? String else { throw HelperError("transcribe needs path") }
  guard SpeechTranscriber.isAvailable else { throw HelperError("speech transcription is not available on this Mac") }
  let wanted = (request["locale"] as? String).map { Locale(identifier: $0) } ?? Locale.current
  // An installed model of the same language beats the system's "equivalent"
  // pick (asked for "en", it chose the uninstalled en-IE over installed en-US).
  let installedLocales = await SpeechTranscriber.installedLocales
  let language = wanted.language.languageCode?.identifier
  let region = (wanted.region ?? Locale.current.region)?.identifier
  let sameLanguage = installedLocales.filter { $0.language.languageCode?.identifier == language }
  let pick = installedLocales.first { $0.identifier(.bcp47) == wanted.identifier(.bcp47) }
    ?? sameLanguage.first { $0.region?.identifier == region }
    ?? sameLanguage.first
  var resolved = pick
  if resolved == nil { resolved = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) }
  guard let locale = resolved else {
    throw HelperError("no speech model for \(wanted.identifier)")
  }
  let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
  let installed = installedLocales.contains { $0.identifier(.bcp47) == locale.identifier(.bcp47) }
  if !installed {
    guard (request["allowDownload"] as? Bool) == true else {
      throw HelperError("the speech model for \(locale.identifier(.bcp47)) is not installed (a one-time system download)")
    }
    if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
      try await install.downloadAndInstall()
    }
  }
  let temp = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-transcribe-\(UUID().uuidString)")
  try FileManager.default.createDirectory(at: temp, withIntermediateDirectories: true)
  defer { try? FileManager.default.removeItem(at: temp) }
  let file = try AVAudioFile(forReading: try await audioURL(for: URL(fileURLWithPath: path), tempDir: temp))
  let analyzer = SpeechAnalyzer(modules: [transcriber])
  let collector = Task { () async throws -> [TranscriptSegment] in
    var segments: [TranscriptSegment] = []
    for try await result in transcriber.results {
      let start = result.range.start.seconds
      segments.append(TranscriptSegment(start: start, end: start + result.range.duration.seconds, text: String(result.text.characters)))
    }
    return segments
  }
  if let last = try await analyzer.analyzeSequence(from: file) {
    try await analyzer.finalizeAndFinish(through: last)
  } else {
    await analyzer.cancelAndFinishNow()
  }
  let segments = try await collector.value
  let duration = Double(file.length) / file.fileFormat.sampleRate
  return [
    "locale": locale.identifier(.bcp47),
    "duration": duration,
    "segments": segments.map { ["start": $0.start, "end": $0.end, "text": $0.text] }
  ]
}

// MARK: - iWork export (Numbers / Pages / Keynote → xlsx / docx / pptx)

/// ext → (app bundle id, AppleScript app name, export format, target extension)
let iworkApps: [String: (bundle: String, app: String, format: String, target: String)] = [
  "numbers": ("com.apple.iWork.Numbers", "Numbers", "Microsoft Excel", "xlsx"),
  "pages": ("com.apple.iWork.Pages", "Pages", "Microsoft Word", "docx"),
  "key": ("com.apple.iWork.Keynote", "Keynote", "Microsoft PowerPoint", "pptx")
]

func installedIworkApps() -> [String] {
  iworkApps.compactMap { ext, app in NSWorkspace.shared.urlForApplication(withBundleIdentifier: app.bundle) == nil ? nil : ext }.sorted()
}

func appleScriptString(_ value: String) -> String {
  "\"" + value.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
}

/// Export through the installed iWork app (one Automation permission, asked by macOS once).
func iworkExport(_ request: [String: Any]) throws -> [String: Any] {
  guard let path = request["path"] as? String, let outDir = request["outDir"] as? String else {
    throw HelperError("iwork-export needs path and outDir")
  }
  let ext = URL(fileURLWithPath: path).pathExtension.lowercased()
  guard let app = iworkApps[ext] else { throw HelperError("not an iWork file: .\(ext)") }
  guard NSWorkspace.shared.urlForApplication(withBundleIdentifier: app.bundle) != nil else {
    throw HelperError("\(app.app) is not installed")
  }
  let out = URL(fileURLWithPath: outDir).appendingPathComponent(URL(fileURLWithPath: path).deletingPathExtension().lastPathComponent + "." + app.target).path
  let script = """
  tell application \(appleScriptString(app.app))
    set theDoc to open (POSIX file \(appleScriptString(path)))
    export theDoc to (POSIX file \(appleScriptString(out))) as \(app.format)
    close theDoc saving no
  end tell
  """
  var error: NSDictionary?
  guard let apple = NSAppleScript(source: script) else { throw HelperError("could not build the export script") }
  _ = apple.executeAndReturnError(&error)
  if let error {
    let message = (error[NSAppleScript.errorMessage] as? String) ?? "export failed"
    let number = (error[NSAppleScript.errorNumber] as? Int) ?? 0
    // -1743: the user has not allowed Mokun to control the app (Privacy → Automation).
    throw HelperError(number == -1743 ? "Mokun is not allowed to control \(app.app) (System Settings → Privacy & Security → Automation)" : message)
  }
  guard FileManager.default.fileExists(atPath: out) else { throw HelperError("\(app.app) did not write the export") }
  return ["path": out, "format": app.target]
}

func capabilities() -> [String: Any] {
  let languages = RecognizeDocumentsRequest().supportedRecognitionLanguages.map { $0.maximalIdentifier }
  return [
    "capabilities": [
      "ocr": ["available": true, "engine": "vision", "languages": languages],
      "rasterize-pdf": ["available": true, "engine": "pdfkit"],
      "decode-image": ["available": true, "engine": "imageio"],
      "pdf-edit": ["available": true, "engine": "pdfkit"],
      "encode-video": ["available": true, "engine": "avfoundation", "codecs": ["h264"], "audio": true],
      "transcribe": SpeechTranscriber.isAvailable
        ? ["available": true, "engine": "speech-analyzer"] as [String: Any]
        : ["available": false, "reason": "speech transcription is not available on this Mac"] as [String: Any],
      "iwork-export": installedIworkApps().isEmpty
        ? ["available": false, "reason": "Numbers, Pages and Keynote are not installed"] as [String: Any]
        : ["available": true, "engine": "iwork-apps", "formats": installedIworkApps()] as [String: Any]
    ]
  ]
}

// MARK: - Entry

@main
struct MokunPlatform {
  static func main() async {
    let args = CommandLine.arguments
    guard args.count >= 2 else { fail("usage: mokun-platform <subcommand> '<json>'") }
    do {
      let request = try parseRequest(args.count >= 3 ? args[2] : nil)
      switch args[1] {
      case "capabilities": emit(capabilities())
      case "ocr": emit(try await ocr(request))
      case "rasterize-pdf": emit(try rasterizePDF(request))
      case "decode-image": emit(try decodeImage(request))
      case "iwork-export": emit(try iworkExport(request))
      case "transcribe": emit(try await transcribe(request))
      case "pdf-edit": emit(try pdfEdit(request))
      case "encode-video": emit(try await encodeVideo(request))
      case "--version", "version": emit(["helper": "mokun-platform", "contract": contractVersion])
      default: fail("unsupported subcommand \(args[1])")
      }
    } catch {
      fail(String(describing: error))
    }
  }
}
