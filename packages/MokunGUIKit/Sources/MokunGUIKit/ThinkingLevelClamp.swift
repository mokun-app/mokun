import Foundation

/// The thinking level a composer shows for the active model, from the stored app setting. A stored
/// level the model does not offer maps onto the model's own catalog (legacy `fast` / `deep` onto its
/// lowest / highest step, `auto` and the rest onto its default), so the picker always marks one of the
/// levels it lists. Pure: both clients pass the capabilities the runtime broadcasts.
public struct ThinkingLevelCatalog: Equatable, Sendable {
    public let controllable: Bool
    public let levelIds: [String]
    public let defaultLevelId: String

    public init(controllable: Bool, levelIds: [String], defaultLevelId: String) {
        self.controllable = controllable
        self.levelIds = levelIds
        self.defaultLevelId = defaultLevelId
    }
}

public enum ThinkingLevelClamp {
    /// Catalog ids a legacy alias stands for, best first.
    private static let aliases: [String: [String]] = [
        "fast": ["off", "none"],
        "deep": ["max", "high", "on"],
    ]

    public static func clamp(_ stored: String, to catalog: ThinkingLevelCatalog) -> String {
        let fallback = catalog.defaultLevelId.isEmpty ? "auto" : catalog.defaultLevelId
        guard catalog.controllable else { return fallback }
        // No level list yet (capabilities not broadcast): keep what is stored.
        guard !catalog.levelIds.isEmpty else { return stored }
        if catalog.levelIds.contains(stored) { return stored }
        let alias = aliases[stored]?.first { catalog.levelIds.contains($0) }
        return alias ?? fallback
    }
}
