import Foundation

/// The runtime's two calls for taking a copied page's newer version over (`previewTakeOver`, `takeOver`), as the
/// sheet needs them. A port of its own so the store is testable without the whole API service.
@MainActor
protocol TakeOverProviding: AnyObject {
    func previewTakeOver(ref: String, sessionId: String) async throws -> TakeOverPreview
    func takeOver(
        _ request: TakeOverRequest, ref: String, sessionId: String
    ) async throws -> TakeOverAnswer
}

/// A conflict is decided for the source's version (`theirs`, what the runtime takes when nothing is said) or the copy's.
enum TakeOverPick: String, Equatable {
    case theirs, ours
}

/// The buttons of the sheet. `takeOver` is the merge without conflicts; `theirs` is the merge with the user's picks.
enum TakeOverButton: Equatable {
    case takeOver, theirs, ours, both, notNow
}

/// The parameters of `takeOver`.
struct TakeOverRequest: Equatable {
    let choice: String
    let resolutions: [String: String]
    let expectedModifiedAtMs: Double?
}

/// What the take-over sheet says and offers for a runtime preview: the question, the one-line summary, the
/// buttons and the per-element rows. Pure; mirrors Tauri `domain/design-take-over-sheet.ts`.
struct TakeOverSheetModel: Equatable {
    struct Button: Equatable {
        let id: TakeOverButton
        let label: String
        let isPrimary: Bool
    }

    struct Row: Equatable, Identifiable {
        let id: String
        let label: String
        let action: String
        let side: TakeOverChange.Side
        var isConflict: Bool { side == .both }
        let pick: TakeOverPick
    }

    /// The sheet's name: the question when both pages changed.
    let title: String
    let summary: [String]
    let note: String
    let buttons: [Button]
    /// "Details per element"; empty when nothing differs.
    let rows: [Row]
    /// More elements differ than the list shows.
    let isTruncated: Bool

    /// `from` is the source in the chip's words ("From your chat “Pitch”"): the button that keeps its version.
    init(_ preview: TakeOverPreview, from: String, picks: [String: TakeOverPick]) {
        title = preview.hasConflicts
            ? String(localized: "Which version do you want to keep?") : String(localized: "Take over the newer version")
        summary = Self.summary(preview)
        note = String(localized: "What you choose becomes a new version. You can undo it.")
        buttons = Self.buttons(preview, from: from, picks: picks)
        rows = preview.changes.map { change in
            Row(
                id: change.id, label: Self.label(of: change), action: Self.word(for: change.action),
                side: change.side, pick: picks[change.id] ?? .theirs)
        }
        isTruncated = preview.truncated
    }

    /// Whether the user moved a conflict away from the source's version.
    static func picksChanged(_ preview: TakeOverPreview, _ picks: [String: TakeOverPick]) -> Bool {
        preview.changes.contains { $0.side == .both && picks[$0.id] == .ours }
    }

    /// The `takeOver` parameters a button sends; nil for "Not now".
    static func request(
        for button: TakeOverButton, preview: TakeOverPreview, picks: [String: TakeOverPick]
    ) -> TakeOverRequest? {
        let choice: String
        switch button {
        case .notNow: return nil
        case .takeOver, .theirs: choice = "theirs"
        case .ours: choice = "ours"
        case .both: choice = "both"
        }
        var resolutions: [String: String] = [:]
        if choice == "theirs" {
            for change in preview.changes where change.side == .both {
                resolutions[change.id] = (picks[change.id] ?? .theirs).rawValue
            }
        }
        return TakeOverRequest(choice: choice, resolutions: resolutions, expectedModifiedAtMs: preview.modifiedAtMs)
    }

    private static func summary(_ preview: TakeOverPreview) -> [String] {
        if preview.upToDate || preview.theirs + preview.ours + preview.both == 0 {
            return [String(localized: "The two pages are the same. Taking over only marks your page as up to date.")]
        }
        var lines: [String] = []
        if preview.both > 0 { lines.append(String(localized: "\(preview.both) elements are different in both versions.")) }
        if preview.twoWay {
            lines.append(String(localized: "This copy has no record of the original, so every difference is yours to decide."))
        }
        if preview.theirs > 0 { lines.append(String(localized: "\(preview.theirs) changes in the newer version")) }
        if preview.ours > 0 { lines.append(String(localized: "\(preview.ours) changes of yours stay.")) }
        return lines
    }

    private static func buttons(_ preview: TakeOverPreview, from: String, picks: [String: TakeOverPick]) -> [Button] {
        let notNow = Button(id: .notNow, label: String(localized: "Not now"), isPrimary: false)
        guard preview.hasConflicts else {
            return [Button(id: .takeOver, label: String(localized: "Take over"), isPrimary: true), notNow]
        }
        let decided = picksChanged(preview, picks)
        return [
            Button(id: .theirs, label: decided ? String(localized: "Take over my choices") : from, isPrimary: true),
            Button(id: .ours, label: String(localized: "Yours"), isPrimary: false),
            Button(id: .both, label: String(localized: "Keep both"), isPrimary: false),
            notNow,
        ]
    }

    private static func word(for action: TakeOverChange.Action) -> String {
        switch action {
        case .changed: return String(localized: "Changed")
        case .added: return String(localized: "Added")
        case .removed: return String(localized: "Removed")
        case .reordered: return String(localized: "Moved")
        }
    }

    private static func label(of change: TakeOverChange) -> String {
        if change.tag == "style" { return String(localized: "Style · \(change.text ?? "")") }
        return DesignElementName.plain(change.text.map { "\(change.tag) · \($0)" } ?? change.tag)
    }
}

/// The sheet's state: opening reads the preview, a button answers it. The runtime refuses in its own words
/// (`stale`, `source_gone`, `page_busy` …) and the sheet shows them; a landed answer closes it.
@MainActor
@Observable
final class TakeOverSheetStore: Identifiable {
    enum Phase: Equatable {
        case loading
        case failed(String)
        case ready(TakeOverPreview)
    }

    nonisolated var id: String { "\(sessionId)/\(ref)" }
    let sessionId: String
    let ref: String
    /// The source in the chip's words.
    let from: String
    private(set) var phase: Phase = .loading
    private(set) var picks: [String: TakeOverPick] = [:]
    private(set) var isWorking = false
    /// The runtime's refusal of the last answer.
    private(set) var error: String?
    /// The variant "Keep both" wrote, once the answer landed.
    private(set) var variantRef: String?
    private(set) var isDone = false

    @ObservationIgnored private let provider: any TakeOverProviding

    init(sessionId: String, ref: String, from: String, provider: any TakeOverProviding) {
        self.sessionId = sessionId
        self.ref = ref
        self.from = from
        self.provider = provider
    }

    var model: TakeOverSheetModel? {
        guard case .ready(let preview) = phase else { return nil }
        return TakeOverSheetModel(preview, from: from, picks: picks)
    }

    func load() async {
        do {
            phase = .ready(try await provider.previewTakeOver(ref: ref, sessionId: sessionId))
        } catch {
            phase = .failed(DesignFailure.text(error))
        }
    }

    func pick(_ id: String, _ pick: TakeOverPick) { picks[id] = pick }

    /// A button: "Not now" only closes; the others ask the runtime.
    func answer(_ button: TakeOverButton) async {
        guard case .ready(let preview) = phase, !isWorking else { return }
        guard let request = TakeOverSheetModel.request(for: button, preview: preview, picks: picks) else {
            isDone = true
            return
        }
        isWorking = true
        error = nil
        defer { isWorking = false }
        do {
            let answer = try await provider.takeOver(request, ref: ref, sessionId: sessionId)
            variantRef = answer.variantRef
            isDone = true
        } catch {
            self.error = DesignFailure.text(error)
        }
    }
}
