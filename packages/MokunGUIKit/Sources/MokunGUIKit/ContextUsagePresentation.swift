import Foundation

/// Shared context-window meter rules (Mac + Companion) over the broadcast
/// `contextTokens` / `maxContextTokens` / `contextWindowSource` / `contextUsageLevel` scalars.
public struct ContextUsagePresentation: Equatable, Sendable {
    /// Shown when the runtime reports `contextWindowSource == "assumed"`; Tauri
    /// `ASSUMED_CONTEXT_WINDOW_NOTE` carries the same sentence.
    public static var assumedWindowNote: String {
        String(
            localized: "The server did not report its context window, so this size is assumed. Set it under Settings › Advanced › Context if it is wrong.",
            bundle: .module
        )
    }

    /// Runtime `contextWindowSource`: nothing reported the window, the size is a guess.
    public static func isWindowAssumed(_ source: String?) -> Bool {
        source == "assumed"
    }

    /// The runtime's `contextUsageLevel`: the one user-facing scale. The client
    /// holds no occupancy cut-off of its own.
    public enum Level: Equatable, Sendable {
        case normal
        case elevated
        case critical

        /// A missing or unknown value (an older runtime) renders as `.normal`.
        public init(wire: String?) {
            switch wire {
            case "critical": self = .critical
            case "elevated": self = .elevated
            default: self = .normal
            }
        }
    }

    public let usedTokens: Int
    public let limitTokens: Int
    /// The limit is a guess — no server or catalog reported it.
    public let windowAssumed: Bool
    public let level: Level

    /// Nil until the runtime knows the window (`maxContextTokens` ≤ 0).
    public init?(usedTokens: Int?, limitTokens: Int?, windowSource: String? = nil, usageLevel: String? = nil) {
        guard let limitTokens, limitTokens > 0 else { return nil }
        self.usedTokens = max(0, usedTokens ?? 0)
        self.limitTokens = limitTokens
        self.windowAssumed = Self.isWindowAssumed(windowSource)
        self.level = Level(wire: usageLevel)
    }

    /// Clamped to 0…1 for gauges.
    public var fraction: Double {
        min(1, Double(usedTokens) / Double(limitTokens))
    }

    /// Floored from the token counts: `fraction * 100` can land just under a whole percent (0.29 * 100).
    public var percent: Int { min(100, Int(Double(usedTokens) * 100 / Double(limitTokens))) }

    /// e.g. `12.3k / 122.9k`.
    public var compactLabel: String {
        "\(Self.compactTokens(usedTokens)) / \(Self.compactTokens(limitTokens))"
    }

    public static func compactTokens(_ n: Int) -> String {
        // 999_950 is where "%.1fk" would round up to "1000.0k".
        if n >= 999_950 { return String(format: "%.1fM", Double(n) / 1_000_000) }
        if n >= 1_000 { return String(format: "%.1fk", Double(n) / 1_000) }
        return "\(n)"
    }
}
