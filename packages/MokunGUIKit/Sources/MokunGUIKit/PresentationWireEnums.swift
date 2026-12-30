import Foundation

/// A wire enum a newer runtime may extend: a value this build does not know reads as `unknown`, the
/// neutral case, so it costs that row's styling and never the message or frame that carries it.
public protocol LenientWireEnum: RawRepresentable, Codable where RawValue == String {
    static var unknown: Self { get }
}

extension LenientWireEnum {
    public init(from decoder: any Decoder) throws {
        self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? Self.unknown
    }
}

/// Where a step stands (runtime `PresentationPhase`).
public enum PresentationPhase: String, LenientWireEnum, Sendable {
    case pending, running, completed, failed, cancelled
    /// A settled row: no spinner that nothing would ever stop, and no failure nobody reported.
    public static var unknown: PresentationPhase { .completed }
}

/// How a finished step asks for attention (runtime `StepTone`).
public enum StepTone: String, Codable, Sendable {
    case warning
}

/// What a step is (runtime `PresentationKind`).
public enum PresentationKind: String, LenientWireEnum, Sendable {
    case thinking, tool, answer
    /// A plain row: `thinking` would fold its text as a thought, `answer` would hide a transcript row.
    public static var unknown: PresentationKind { .tool }
}

/// The glyph family of a step (runtime `PresentationIcon`); each app maps it to its own symbols.
public enum PresentationIcon: String, LenientWireEnum, Sendable {
    case read, write, terminal, web, search, git, document, browser, memory, mcp, image, tool
    /// The generic tool glyph.
    public static var unknown: PresentationIcon { .tool }
}
