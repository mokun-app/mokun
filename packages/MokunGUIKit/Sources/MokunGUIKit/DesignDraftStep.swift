import Foundation

/// What a running write step says about its draft (runtime `StepDesignDraft`); the preview reloads
/// the draft per `revision`.
public struct DesignDraftStep: Codable, Hashable, Sendable {
    /// The chat file the write targets, as the page route names it.
    public let ref: String
    /// Strictly increasing; changes whenever the served draft changes.
    public let revision: Int
    public let startedAt: TimeInterval
    /// The served draft renders something; false while the page is a head or an unfinished script.
    public let visible: Bool
    /// Characters of source streamed so far.
    public let chars: Int

    private enum CodingKeys: String, CodingKey { case ref, revision, startedAt, visible, chars }

    public init(ref: String, revision: Int, startedAt: TimeInterval = 0, visible: Bool = true, chars: Int = 0) {
        self.ref = ref
        self.revision = revision
        self.startedAt = startedAt
        self.visible = visible
        self.chars = chars
    }

    /// Missing or mistyped fields leave an unusable draft (`isUsable` false) instead of failing the step it rides on.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        ref = (try? container.decode(String.self, forKey: .ref)) ?? ""
        revision = (try? container.decode(Int.self, forKey: .revision)) ?? -1
        startedAt = (try? container.decode(Double.self, forKey: .startedAt)) ?? 0
        // A runtime that does not say publishes visible drafts only.
        visible = (try? container.decode(Bool.self, forKey: .visible)) ?? true
        chars = max(0, (try? container.decode(Int.self, forKey: .chars)) ?? 0)
    }

    public var isUsable: Bool { !ref.isEmpty && revision >= 0 }
}
