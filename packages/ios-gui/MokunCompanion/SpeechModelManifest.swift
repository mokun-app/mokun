import Foundation

/// The two synthesis engines of the speech plane; raw values are the runtime's engine ids.
enum SpeechEngine: String, CaseIterable, Sendable {
    /// 31 languages, no Chinese.
    case supertonic
    /// Mandarin with English words.
    case kokoroChinese = "kokoro-zh"
}

/// One model file the Mac lists (`GET /api/speech/models`).
struct SpeechModelFile: Codable, Hashable, Sendable {
    /// Relative path inside the engine folder, `/`-separated.
    let name: String
    let size: Int64
    let sha256: String
}

struct SpeechModelEngineEntry: Codable, Equatable, Sendable {
    let id: String
    /// Changes whenever the staged files change.
    let version: String
    let files: [SpeechModelFile]
}

/// The Mac's list of the engines it has staged. An engine id this build does not know is ignored.
struct SpeechModelManifest: Decodable, Equatable, Sendable {
    let engines: [SpeechModelEngineEntry]

    func entry(for engine: SpeechEngine) -> SpeechModelEngineEntry? {
        engines.first { $0.id == engine.rawValue }
    }
}

/// Which files of an engine folder synthesis reads (mirrors the runtime's `speech-model-paths.ts`),
/// and where they sit once downloaded.
enum SpeechEngineFiles {
    static func required(_ engine: SpeechEngine) -> [String] {
        switch engine {
        case .supertonic:
            return [
                "duration_predictor.int8.onnx", "text_encoder.int8.onnx", "vector_estimator.int8.onnx",
                "vocoder.int8.onnx", "tts.json", "unicode_indexer.bin", "voice.bin"
            ]
        case .kokoroChinese:
            return ["voices.bin", "tokens.txt", "lexicon-us-en.txt", "lexicon-zh.txt"]
        }
    }

    /// Kokoro ships its model as `model.int8.onnx` (or, unquantized, `model.onnx`).
    static let kokoroModels = ["model.int8.onnx", "model.onnx"]

    /// Whether `names` carry everything `engine` needs to start.
    static func isComplete(_ engine: SpeechEngine, names: Set<String>) -> Bool {
        guard required(engine).allSatisfy(names.contains) else { return false }
        return engine != .kokoroChinese || kokoroModels.contains(where: names.contains)
    }

    /// Files no engine configuration reads: the Chinese word-segmentation dictionary folder.
    static func isNeeded(_ name: String) -> Bool { !name.hasPrefix("dict/") }

    /// Rule FSTs of the Chinese engine, comma-joined in the form sherpa reads; those the folder holds.
    static let kokoroRuleFsts = ["date-zh.fst", "number-zh.fst", "phone-zh.fst"]
}

/// A manifest `name` is a path the Mac chose: it may only ever point inside the engine folder.
enum SpeechModelPath {
    /// The `/`-separated components of `name`, nil unless every one is a plain file or folder name.
    static func components(of name: String) -> [String]? {
        guard !name.isEmpty, !name.hasPrefix("/"), !name.contains("\\"), !name.contains("\0") else { return nil }
        let parts = name.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
        guard parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }) else { return nil }
        return parts
    }

    /// `name` below `folder`; nil for a name that would leave it.
    static func url(of name: String, in folder: URL) -> URL? {
        guard let parts = components(of: name) else { return nil }
        let resolved = parts.reduce(folder) { $0.appendingPathComponent($1) }
        return resolved.standardizedFileURL.path.hasPrefix(folder.standardizedFileURL.path + "/") ? resolved : nil
    }

    /// The route path of a file (`supertonic/dict/x.bin` → percent-encoded per component).
    static func routePath(engine: SpeechEngine, name: String) -> String? {
        guard let parts = components(of: name) else { return nil }
        let encoded = ([engine.rawValue] + parts).map {
            $0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? $0
        }
        return encoded.joined(separator: "/")
    }
}

/// What a finished install leaves in the engine folder (`.installed.json`).
struct SpeechInstalledRecord: Codable, Equatable, Sendable {
    let version: String
    let files: [SpeechModelFile]
}

/// What a download has to fetch for one engine, given what is installed.
struct SpeechModelPlan: Equatable, Sendable {
    let engine: SpeechEngine
    let version: String
    /// Every file the installed folder will hold.
    let files: [SpeechModelFile]
    /// Files of the installed folder that stay as they are (same name, size and digest).
    let reusable: [SpeechModelFile]
    let toDownload: [SpeechModelFile]
    /// The version the folder holds now; nil when the engine is not installed.
    let installedVersion: String?

    var downloadBytes: Int64 { toDownload.reduce(0) { $0 + $1.size } }
    var totalBytes: Int64 { files.reduce(0) { $0 + $1.size } }
    var isUpToDate: Bool { installedVersion == version && toDownload.isEmpty }

    enum Failure: Error, Equatable {
        case engineNotOnComputer
        case incompleteEngine
        case unsafeFileName(String)
    }

    static func make(
        engine: SpeechEngine, manifest: SpeechModelManifest, installed: SpeechInstalledRecord?
    ) throws -> SpeechModelPlan {
        guard let entry = manifest.entry(for: engine) else { throw Failure.engineNotOnComputer }
        let wanted = entry.files.filter { SpeechEngineFiles.isNeeded($0.name) }
        if let bad = wanted.first(where: { SpeechModelPath.components(of: $0.name) == nil }) {
            throw Failure.unsafeFileName(bad.name)
        }
        guard SpeechEngineFiles.isComplete(engine, names: Set(wanted.map(\.name))) else { throw Failure.incompleteEngine }
        let held = Set(installed?.files ?? [])
        return SpeechModelPlan(
            engine: engine, version: entry.version, files: wanted,
            reusable: wanted.filter(held.contains), toDownload: wanted.filter { !held.contains($0) },
            installedVersion: installed?.version)
    }
}
