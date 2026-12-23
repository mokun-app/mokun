// ViewModels/LocalModelText.swift
// Facts about local models in words a person without background knowledge can use: sizes, how exact a
// version is, how long a conversation gets, what went wrong.

import Foundation

enum LocalModelText {
    /// A size on disk or on the wire: whole gigabytes from ten up, one decimal below.
    static func disk(_ bytes: Double) -> String {
        unbroken(rounded(bytes, unit: 1_000_000_000).formatted(.byteCount(style: .file, allowedUnits: [.gb, .mb, .kb])))
    }

    /// The heading over what a model takes; "Memory" alone is what Mokun remembers.
    static var memoryHeading: String {
        String(localized: "localModel.memory", defaultValue: "Memory", comment: "The computer's memory (RAM), heading over what a model takes of it")
    }

    /// Memory, counted like the computer's own: a Mac with 65,536 MiB has 64 GB.
    static func memory(_ mib: Double) -> String {
        unbroken(rounded(mib * 1_048_576, unit: 1_073_741_824).formatted(.byteCount(style: .memory, allowedUnits: [.gb, .mb])))
    }

    /// A line never ends between the number and its unit.
    private static func unbroken(_ size: String) -> String { size.replacingOccurrences(of: " ", with: "\u{00A0}") }

    private static func rounded(_ bytes: Double, unit: Double) -> Int64 {
        let step = bytes >= 10 * unit ? unit : bytes >= unit ? unit / 10 : 1
        return Int64((bytes / step).rounded() * step)
    }

    /// "52 GB download"
    static func download(_ bytes: Double) -> String {
        String(localized: "\(disk(bytes)) download", comment: "Local model: size of the download, e.g. 52 GB download")
    }

    static func context(_ tokens: Int) -> String {
        String(localized: "\(tokens / 1_000)k context", comment: "Local model server: context window in thousands of tokens")
    }

    /// A printed page holds about 650 tokens; the answer is rounded to a number one would say.
    static func pages(tokens: Int) -> Int {
        let pages = Double(tokens) / 650
        let step: Double = pages >= 100 ? 50 : pages >= 20 ? 10 : 5
        return Int(max(step, (pages / step).rounded() * step))
    }

    static func what(images: Bool) -> String {
        images
            ? String(localized: "Understands text and images", comment: "Local model: what it can read")
            : String(localized: "Understands text", comment: "Local model: what it can read")
    }

    // MARK: - Versions

    /// "Q6": the step a version name such as `UD-Q6_K_XL` stands for.
    static func step(bits: Double?) -> String? {
        bits.map { "Q\(Int($0))" }
    }

    static func quality(bits: Double?) -> String? {
        guard let bits else { return nil }
        switch bits {
        case ..<4: return String(localized: "Very compact", comment: "Quality of a model version, below 4 bits per weight")
        case ..<5: return String(localized: "localModel.quality.compact", defaultValue: "Compact", comment: "Quality of a model version, 4 bits per weight")
        case ..<6: return String(localized: "localModel.quality.balanced", defaultValue: "Balanced", comment: "Quality of a model version, 5 bits per weight")
        case ..<8: return String(localized: "Close to original", comment: "Quality of a model version, 6 bits per weight")
        default: return String(localized: "Original-like", comment: "Quality of a model version, 8 bits per weight and more")
        }
    }

    static func qualityNote(bits: Double?) -> String? {
        guard let bits else { return nil }
        switch bits {
        case ..<4: return String(localized: "Noticeably less exact", comment: "What a model version is good for")
        case ..<5: return String(localized: "Good for everyday use", comment: "What a model version is good for")
        case ..<6: return String(localized: "A little more exact", comment: "What a model version is good for")
        case ..<8: return String(localized: "Hard to tell from the original", comment: "What a model version is good for")
        default: return String(localized: "The most exact", comment: "What a model version is good for")
        }
    }

    static func fit(_ fit: LocalModelFit) -> String {
        switch fit {
        case .fits: String(localized: "Fits well", comment: "Whether a model fits this computer's memory")
        case .tight: String(localized: "Tight", comment: "Whether a model fits this computer's memory: shorter conversations only")
        case .tooLarge: String(localized: "Too large", comment: "Whether a model fits this computer's memory")
        }
    }

    /// `apache-2.0` as people write it; a tag that names no license is left out.
    static func license(_ tag: String?) -> String? {
        guard let tag, !tag.isEmpty, tag != "other", tag != "unknown" else { return nil }
        if tag.count <= 3 { return tag.uppercased() }
        let words = tag.replacingOccurrences(of: "-", with: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    // MARK: - Search results

    struct Fact: Equatable {
        let name: String
        let value: String
    }

    /// "412K"
    static func count(_ number: Double) -> String { ComposerContextPopover.compactNumber(Int(number)) }

    static func downloads(_ number: Double) -> String {
        String(localized: "\(count(number)) downloads last month", comment: "Model on Hugging Face; the argument is a number such as 412K")
    }

    /// "Google · 4 months ago"
    @MainActor
    static func origin(_ result: LocalSearchResult, makers: ModelMakers) -> String {
        [result.maker.isEmpty ? nil : makers.name(result.maker), day(result.releasedAt).map(ago)].compactMap { $0 }.joined(separator: " · ")
    }

    static func usage(_ packing: LocalModelPacking) -> String {
        [
            downloads(packing.downloads),
            packing.likes > 0 ? String(localized: "\(count(packing.likes)) likes", comment: "Model on Hugging Face; the argument is a number such as 1.2K") : nil,
            day(packing.updatedAt).map { String(localized: "Updated \(ago($0))", comment: "Model on Hugging Face; the argument reads 6 days ago") }
        ].compactMap { $0 }.joined(separator: " · ")
    }

    static func facts(_ result: LocalSearchResult) -> [Fact] {
        [
            result.parameters.map { Fact(name: String(localized: "Parameters", comment: "Size of a model: its number of weights"), value: count($0)) },
            result.architecture.map { Fact(name: String(localized: "Architecture", comment: "How a model is built, e.g. qwen3moe"), value: $0) },
            result.contextTokens.map { Fact(name: String(localized: "Context"), value: count(Double($0))) },
            license(result.license).map { Fact(name: String(localized: "License", comment: "Under which terms a model may be used"), value: $0) }
        ].compactMap { $0 }
    }

    private static func ago(_ date: Date) -> String { date.formatted(.relative(presentation: .named)) }

    /// `2026-11-02T08:00:00.000Z`, `2026-11-02` or `2026-11`.
    static func day(_ text: String?) -> Date? {
        guard let text else { return nil }
        let day = text.count == 7 ? "\(text)-01" : String(text.prefix(10))
        return try? Date(day, strategy: .iso8601.year().month().day())
    }

    // MARK: - Downloads

    static func progress(_ download: LocalDownload) -> String {
        let amount = String(
            localized: "\(disk(download.bytes)) of \(disk(download.totalBytes))",
            comment: "Download progress, e.g. 12 GB of 52 GB"
        )
        guard download.phase == .running, let left = download.secondsLeft.map(timeLeft) else { return amount }
        return "\(amount) · \(left)"
    }

    static func timeLeft(_ seconds: Double) -> String {
        let minutes = max(1, Int((seconds / 60).rounded(.up)))
        guard minutes >= 90 else {
            return String(localized: "about \(minutes) min left", comment: "Download: remaining time in minutes")
        }
        return String(localized: "about \(Int((Double(minutes) / 60).rounded())) h left", comment: "Download: remaining time in hours")
    }

    static func failure(_ download: LocalDownload) -> String {
        switch download.failure ?? .fallback {
        case .diskFull:
            guard let missing = download.missingBytes else { return String(localized: "The drive is full.") }
            return String(localized: "\(disk(missing)) more space is needed on the drive.", comment: "Download failed; the argument is a size, e.g. 12 GB")
        case .folderUnavailable: return String(localized: "The drive for models is not connected.")
        case .damaged: return String(localized: "The files arrived damaged. Try again.")
        case .gated: return gated
        case .gone: return String(localized: "This version is no longer on Hugging Face.")
        case .unreachable: return String(localized: "Hugging Face cannot be reached.")
        }
    }

    static func refusal(_ error: Error) -> String {
        guard let refusal = error as? LocalModelsRefusal else { return error.localizedDescription }
        switch refusal {
        case .notFound: return String(localized: "This version is no longer on Hugging Face.")
        case .gated: return gated
        case .busy: return String(localized: "Hugging Face is busy. Try again in a few minutes.")
        case .unreachable: return String(localized: "Hugging Face cannot be reached.")
        case .unavailable: return String(localized: "Mokun's own engine is not part of this build.")
        case .inUse: return String(localized: "A chat is using this model right now. Try again when it has finished.")
        case .tooWide: return String(localized: "This folder holds all your files. Choose the one with the models.")
        case .refused: return String(localized: "One of the extra start options is not allowed.")
        }
    }

    static var gated: String {
        String(localized: "Its maker asks for your agreement on Hugging Face first. Mokun cannot download such models.")
    }

    // MARK: - Other apps

    /// Named where only one app's models are here.
    static func alsoUse(_ apps: [LocalLibrary.OtherApp]) -> String {
        guard apps.count == 1, let source = apps.first.flatMap({ source($0.source) }) else {
            return String(localized: "Also use models from other apps")
        }
        return String(localized: "Also use \(source)'s models", comment: "Switch; the argument is an app's name, e.g. LM Studio")
    }

    static func noSecondCopy(_ apps: [LocalLibrary.OtherApp]) -> String { noSecondCopy(apps.reduce(0) { $0 + $1.models }) }

    static func noSecondCopy(_ count: Int) -> String {
        return String(localized: "\(ProviderStatusText.modelCount(count)), no second copy", comment: "Models of other apps are used where they are; the argument reads 4 models")
    }

    /// "4 in LM Studio's folder, no second copy"
    static func whereFound(_ apps: [LocalLibrary.OtherApp]) -> String {
        guard apps.count == 1, let app = apps.first, let source = source(app.source) else { return noSecondCopy(apps) }
        return String(localized: "\(app.models) in \(source)'s folder, no second copy", comment: "Models of another app: their number, the app's name")
    }

    /// "Q6 · 52 GB · 131k context · LM Studio · Customized"
    static func facts(_ model: LocalModel, isCustomized: Bool = false) -> String {
        let customized = isCustomized ? String(localized: "Customized", comment: "Local model: the user changed its automatic settings") : nil
        return [step(bits: model.bits) ?? model.quant, disk(model.sizeBytes), context(model.contextTokens), source(model.source), customized]
            .compactMap { $0 }.joined(separator: " · ")
    }

    /// The app that downloaded a model; nil for Mokun itself.
    static func source(_ source: LocalModelSource) -> String? {
        switch source {
        case .own, .folder: nil
        case .lmstudio: "LM Studio"
        case .huggingface: "Hugging Face"
        }
    }

    // MARK: - Folder

    static func name(_ folder: LocalLibrary.Folder) -> String {
        folder.standard
            ? String(localized: "Mokun models", comment: "Folder of the models Mokun downloaded")
            : URL(fileURLWithPath: folder.path).lastPathComponent
    }

    /// "On this Mac, 212 GB free · 4 models"
    static func facts(_ folder: LocalLibrary.Folder) -> String {
        guard folder.connected, folder.models > 0 else { return place(folder) }
        return "\(place(folder)) · \(ProviderStatusText.modelCount(folder.models))"
    }

    /// "On this Mac, 212 GB free"; a folder on another drive goes by the drive's name.
    static func place(_ folder: LocalLibrary.Folder) -> String {
        guard folder.connected else {
            return String(localized: "The drive for models is not connected.").trimmingCharacters(in: CharacterSet(charactersIn: ".。"))
        }
        let free = disk(folder.freeBytes)
        let parts = URL(fileURLWithPath: folder.path).pathComponents
        if parts.count > 2, parts[1] == "Volumes" {
            return String(localized: "Drive \(parts[2]), \(free) free", comment: "Where models are kept: name of a drive, free space")
        }
        return String(localized: "On this Mac, \(free) free", comment: "Where models are kept; the argument is the free space")
    }

    /// "New models go to Archive · Drive Travel, 1.4 TB free"; what stops the models comes first.
    static func whereKept(_ library: LocalLibrary) -> String {
        if let engine = library.engine, !engine.found { return missing(engine) }
        guard let folder = library.folder else { return "" }
        let target = String(localized: "New models go to \(name(folder))", comment: "The argument is the name of a folder")
        let gone = library.folders.filter { !$0.connected && !$0.downloads }.count
        let missing = gone > 0 ? String(localized: "\(gone) drives missing", comment: "Folders whose drive is not connected") : nil
        return [target, place(folder), missing].compactMap { $0 }.joined(separator: " · ")
    }

    static func missing(_ engine: LocalLibrary.EngineFile) -> String {
        String(localized: "\(engine.path) is not there anymore.", comment: "The argument is the path of a file")
    }
}
