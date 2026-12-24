// Models/LocalEngine.swift
// Mokun's own engine and its models as the runtime reports them: the `localEngine` state field
// and the answers of the local-model calls (`local-engine/local-library-types.ts`).

import Foundation

/// Decodes a word this build does not know as `fallback` instead of dropping the whole answer.
protocol LenientWireWord: RawRepresentable, Codable where RawValue == String {
    static var fallback: Self { get }
}

extension LenientWireWord {
    init(from decoder: Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .fallback
    }
}

/// `tight`: it runs, but the conversation has to stay shorter than usual.
enum LocalModelFit: String, LenientWireWord {
    case fits, tight, tooLarge
    static let fallback = LocalModelFit.fits
}

/// Memory a model takes on this computer, in MiB. A word table is read from the disk and takes none.
struct LocalMemoryUse: Codable, Hashable {
    let modelMiB: Double
    let conversationMiB: Double
    let tableMiB: Double
}

struct LocalDownload: Codable, Hashable, Identifiable {
    enum Phase: String, LenientWireWord {
        case waiting, running, paused, failed
        static let fallback = Phase.waiting
    }

    enum Failure: String, LenientWireWord {
        case diskFull = "disk-full"
        case folderUnavailable = "folder-unavailable"
        case damaged, gated, gone, unreachable
        static let fallback = Failure.unreachable
    }

    let id: String
    let name: String
    /// Account of the maker on Hugging Face (`HubMaker`).
    let maker: String
    let quant: String?
    let phase: Phase
    let bytes: Double
    let totalBytes: Double
    /// While it runs, once its speed is known.
    let secondsLeft: Double?
    let failure: Failure?
    /// With `diskFull`: what is missing on the drive.
    let missingBytes: Double?

    var fraction: Double { totalBytes > 0 ? min(1, bytes / totalBytes) : 0 }
}

/// A model Mokun suggests, with the facts behind the suggestion.
struct LocalSuggestion: Codable, Hashable, Identifiable {
    let id: String
    let repo: String
    let version: String
    let name: String
    let quant: String?
    let bits: Double?
    let downloadBytes: Double
    let images: Bool
    let license: String?
    let contextTokens: Int
    let memory: LocalMemoryUse
    /// About how fast it writes; nil where only a run could tell.
    let tokensPerSecond: Double?
    /// Public tests its strength is judged by.
    let tests: Int
}

struct LocalSuggestions: Codable, Hashable {
    enum Phase: String, LenientWireWord {
        case looking, ready, failed
        static let fallback = Phase.looking
    }

    let phase: Phase
    /// The smaller one was looked for too.
    let complete: Bool?
    /// Ready without one: no good model fits this computer.
    let best: LocalSuggestion?
    let smaller: LocalSuggestion?
}

/// The part that changes by itself (`AgentState.localEngine`).
struct LocalEngineStatus: Codable, Hashable {
    enum Phase: String, LenientWireWord {
        case off, waiting, loading, ready, stopping, failed
        static let fallback = Phase.off
    }

    let phase: Phase
    /// The model the phase is about.
    let model: String?
    /// While it loads: what there is to say beyond that.
    let loadingText: String?
    /// Why the last start failed, where the reason is known.
    let failureText: String?
    /// The engine said something before it failed.
    var hasLog: Bool?
    /// Memory the loaded model takes.
    let usedMiB: Double?
    let downloads: [LocalDownload]
    /// nil until somebody asked for one.
    let suggestions: LocalSuggestions?
    let account: HubAccount?
}

/// The sign-in at Hugging Face, for models whose publisher asks for an agreement.
struct HubAccount: Codable, Hashable {
    enum State: String, LenientWireWord {
        case signedOut = "signed-out", signingIn = "signing-in", signedIn = "signed-in"
        static let fallback = State.signedOut
    }

    enum Failure: String, LenientWireWord {
        case declined, unreachable, expired
        case timedOut = "timed-out", noSafePlace = "no-safe-place"
        static let fallback = Failure.unreachable
    }

    let state: State
    let name: String?
    /// Why the last sign-in did not work, or ended.
    let failure: Failure?
}

/// `AppSettings.localEngine`: what the user chose for Mokun's own engine; everything absent is automatic.
struct LocalEngineChoices: Codable, Hashable {
    /// The engine's id among the providers.
    static let providerId = "mokun"
    /// Its name there: the app's own.
    static let displayName = "Mokun"

    /// Folder new models go to; the standard one when absent.
    var modelsDir: String?
    /// Every folder the user added.
    var moreModelDirs: [String]?
    /// Also offer the models other apps on this Mac already downloaded.
    var useOtherAppsModels: Bool?
    /// A `llama-server` of the user's own instead of the bundled one.
    var engineFile: String?
    /// Faster engines the user does not want to hear about again.
    var hiddenEngines: [String]?
    /// Per model id.
    var models: [String: LocalModelChoices]?
}

/// What the user chose for one model; what is absent is automatic.
struct LocalModelChoices: Codable, Hashable {
    /// Conversation length.
    var contextTokens: Int?
    /// The word table is read from the disk instead of being kept in memory.
    var tableOnDisk: Bool?
    /// Unused this long, the model leaves the memory; 0 = it stays.
    var idleMinutes: Double?
    var temperature: Double?
    /// Layers on the graphics chip.
    var gpuLayers: Int?
    /// Bits per number of the conversation's memory, 8 or 16.
    var cacheBits: Int?
    /// False leaves out the part that sees images.
    var images: Bool?
    var startOptions: String?

    var isAutomatic: Bool { self == LocalModelChoices() }
}

/// A model being customized: what the choices come to on this Mac.
struct LocalModelSetup: Codable, Hashable {
    struct Automatic: Codable, Hashable {
        let contextTokens: Int
        let idleMinutes: Double
        let tableOnDisk: Bool
    }

    struct Need: Codable, Hashable {
        let fit: LocalModelFit
        /// What a model may take here.
        let budgetMiB: Double
        let modelMiB: Double
        /// The word table where it is kept in memory.
        let tableMiB: Double
        let conversationMiB: Double

        var totalMiB: Double { modelMiB + tableMiB + conversationMiB }
        /// More than a model may take here.
        var overMiB: Double { max(0, totalMiB - budgetMiB) }
    }

    struct WordTable: Codable, Hashable {
        let sizeMiB: Double
        let onDisk: Bool
        /// Its drive answers too slowly to read from it while the model writes.
        var slowDrive: Bool?
    }

    let id: String
    let name: String
    let repo: String
    let version: String
    /// The choices this answer is about.
    let choices: LocalModelChoices
    let contextTokens: Int
    let shortestTokens: Int
    let trainedTokens: Int
    let automatic: Automatic
    /// nil when the engine cannot tell.
    let need: Need?
    let wordTable: WordTable?
    let layers: Int?
    let images: Bool
    /// The first typed start option that is not allowed.
    let refusedOption: String?
}

/// Where a model's files come from.
enum LocalModelSource: String, LenientWireWord {
    /// `folder`: one the user added.
    case own, folder, lmstudio, huggingface
    static let fallback = LocalModelSource.own
}

struct LocalModel: Codable, Hashable, Identifiable {
    /// The id chats use.
    let id: String
    let name: String
    /// Account of the maker on Hugging Face (`HubMaker`); empty where nothing names one.
    let maker: String
    let file: String
    let quant: String?
    let bits: Double?
    let sizeBytes: Double
    let images: Bool
    let source: LocalModelSource
    let fit: LocalModelFit
    let contextTokens: Int
    let memory: LocalMemoryUse

    /// `owner/repo`; a file that was put into a folder by hand goes by its own name.
    var isFromRepository: Bool { id.contains("/") }
}

/// What Mokun does with a folder: puts new models there, only looks there, or neither.
enum LocalModelFolderUse: String {
    case downloads, search, none
}

struct LocalLibrary: Codable, Hashable {
    struct Computer: Codable, Hashable {
        let name: String
        let totalMiB: Double
        /// What a model may take of it.
        let budgetMiB: Double
    }

    struct Folder: Codable, Hashable, Identifiable {
        let path: String
        /// Mokun's own, which is always there.
        let standard: Bool
        /// New models go here.
        let downloads: Bool
        /// False while its drive is not connected.
        let connected: Bool
        let freeBytes: Double
        let models: Int

        var id: String { path }
    }

    struct OtherApp: Codable, Hashable {
        let source: LocalModelSource
        let models: Int
    }

    struct EngineFile: Codable, Hashable {
        let path: String
        let found: Bool
    }

    let available: Bool
    let computer: Computer
    /// The user's own engine; nil while the bundled one is used.
    let engine: EngineFile?
    /// Where Mokun looks for models, the standard folder first.
    let folders: [Folder]
    let otherApps: [OtherApp]
    let models: [LocalModel]
    /// Disk space of what the engine has read and keeps, so chats start at once.
    let savedBytes: Double
    /// nil when there is none, or the user put it away.
    let faster: FasterEngineHint?

    /// Where new models go.
    var folder: Folder? { folders.first(where: \.downloads) }
}

/// Engines of other makers that are quicker with some of the installed models.
struct FasterEngineHint: Codable, Hashable {
    struct Engine: Codable, Hashable, Identifiable {
        let id: String
        let name: String
        let url: URL
    }

    let engines: [Engine]
    /// Names of the installed models they run from the same file.
    let models: [String]?
}

/// One model in the results of a search.
struct LocalSearchResult: Codable, Hashable, Identifiable {
    /// Where its files are taken from unless another packing is chosen.
    let repo: String
    let name: String
    /// Account of the maker on Hugging Face (`HubMaker`).
    let maker: String
    /// One sentence, in English.
    let description: String?
    let images: Bool
    let tools: Bool
    let thinking: Bool
    /// Day the model came out, or its files were put up.
    let releasedAt: String?
    let parameters: Double?
    let architecture: String?
    let contextTokens: Int?
    let license: String?
    /// nil when the number of weights leaves it open.
    let fit: LocalModelFit?
    /// Everyone who packed it, that of `repo` first.
    let packings: [LocalModelPacking]

    var id: String { repo }
}

/// A repository that holds a model's files.
struct LocalModelPacking: Codable, Hashable, Identifiable {
    let repo: String
    let packer: String
    /// In the last month.
    let downloads: Double
    let likes: Double
    let gated: Bool
    let updatedAt: String?

    var id: String { repo }
}

/// The proper name and the logo of an account on Hugging Face.
struct HubMaker: Codable, Hashable, Identifiable {
    let id: String
    let name: String
    /// A small picture as a `data:` URL.
    let logo: String?
}

struct LocalModelVersion: Codable, Hashable, Identifiable {
    let version: String
    let quant: String?
    let bits: Double?
    /// One of the few that differ noticeably; the others are finer steps between them.
    let main: Bool
    let downloadBytes: Double
    let installed: Bool
    /// nil until measured.
    let fit: LocalModelFit?
    let memory: LocalMemoryUse?
    let contextTokens: Int?
    /// It fits, but writes too slowly here to work with.
    var slow: Bool?

    var id: String { version }
}

struct LocalRepository: Codable, Hashable {
    let repo: String
    let name: String
    let packer: String
    let gated: Bool
    let images: Bool
    let trainedTokens: Int?
    let recommended: String?
    let versions: [LocalModelVersion]
}

/// Why a local-model call was refused.
enum LocalModelsRefusal: String, LenientWireWord, Error {
    case notFound = "not-found"
    case tooWide = "too-wide"
    case inUse = "in-use"
    case gated, busy, unreachable, unavailable, refused
    static let fallback = LocalModelsRefusal.unreachable
}
